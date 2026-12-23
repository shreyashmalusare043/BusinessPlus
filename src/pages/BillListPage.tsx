import { ChevronDown, CircleDollarSign, Clock3, Download, Eye, FileText, Plus, Printer, WalletCards, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { checkSubscriptionStatus, getAllMyBills, getBillById, getBillItemsForBills, getBillsByDateRange, getBillsByPaymentDateRange, getMyCompany, getMyCustomers, updateBillPaymentStatus } from '@/db/api';
import { getBillDrafts } from '@/lib/billDrafts';
import { supabase } from '@/db/supabase';
import type { Bill, BillItem, BillWithItems, Company, Customer } from '@/types';
import { createBillPdfBase64 } from '@/lib/paymentEmail';
import DocumentSearchInput from '@/components/common/DocumentSearchInput';
import { BillCopy } from './ViewBillPage';
import { Watermark } from '@/components/ui/watermark';
import { useReactToPrint } from 'react-to-print';

interface BillListFilters {
  searchQuery: string;
  selectedCompanies: string[];
  filterFromDate: string;
  filterToDate: string;
  filterPaymentStatus: 'all' | 'paid' | 'pending' | 'unpaid' | 'partially_paid';
}

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(amount);

function getStoredBillFilters(storageKey: string): BillListFilters {
  const defaultFilters: BillListFilters = {
    searchQuery: '',
    selectedCompanies: [],
    filterFromDate: '',
    filterToDate: '',
    filterPaymentStatus: 'all',
  };

  try {
    const stored = sessionStorage.getItem(storageKey);
    if (!stored) return defaultFilters;
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== 'object') return defaultFilters;

    const filters = parsed as Partial<BillListFilters>;
    return {
      searchQuery: typeof filters.searchQuery === 'string' ? filters.searchQuery : defaultFilters.searchQuery,
      selectedCompanies: Array.isArray(filters.selectedCompanies)
        ? filters.selectedCompanies.filter((name): name is string => typeof name === 'string')
        : defaultFilters.selectedCompanies,
      filterFromDate: typeof filters.filterFromDate === 'string' ? filters.filterFromDate : defaultFilters.filterFromDate,
      filterToDate: typeof filters.filterToDate === 'string' ? filters.filterToDate : defaultFilters.filterToDate,
      filterPaymentStatus: ['all', 'paid', 'pending', 'unpaid', 'partially_paid'].includes(filters.filterPaymentStatus || '')
        ? filters.filterPaymentStatus as BillListFilters['filterPaymentStatus']
        : defaultFilters.filterPaymentStatus,
    };
  } catch (error) {
    console.error('Failed to restore bill list filters:', error);
    return defaultFilters;
  }
}

export default function BillListPage() {
  const { user, profile } = useAuth();
  const filterStorageKey = `businessplus:bills-filters:${user?.id || 'anonymous'}`;
  const [storedFilters] = useState(() => getStoredBillFilters(filterStorageKey));
  const [bills, setBills] = useState<Bill[]>([]);
  const [billItems, setBillItems] = useState<BillItem[]>([]);
  const [draftCount, setDraftCount] = useState(0);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportLoading, setExportLoading] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [exportCompanies, setExportCompanies] = useState<string[]>([]);
  const [exportPaymentStatus, setExportPaymentStatus] = useState<'all' | 'paid' | 'pending' | 'unpaid' | 'partially_paid'>('all');
  const [filterFromDate, setFilterFromDate] = useState(storedFilters.filterFromDate);
  const [filterToDate, setFilterToDate] = useState(storedFilters.filterToDate);
  const [filterPaymentStatus, setFilterPaymentStatus] = useState<'all' | 'paid' | 'pending' | 'unpaid' | 'partially_paid'>(storedFilters.filterPaymentStatus);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState(storedFilters.searchQuery);
  const [selectedCompanies, setSelectedCompanies] = useState<string[]>(storedFilters.selectedCompanies);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewBill, setPreviewBill] = useState<BillWithItems | null>(null);
  const [previewCompany, setPreviewCompany] = useState<Company | null>(null);
  const [previewWatermark, setPreviewWatermark] = useState(false);
  const previewPrintRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const handlePrintPreview = useReactToPrint({
    contentRef: previewPrintRef,
    documentTitle: previewBill ? `Bill_${previewBill.bill_no}` : 'Bill',
    pageStyle: `
      @page { size: A4; margin: 10mm; }
      html, body { margin: 0 !important; padding: 0 !important; background: white !important; }
      body * { visibility: hidden; }
      #bill-preview-print-area, #bill-preview-print-area * { visibility: visible !important; }
      #bill-preview-print-area { position: absolute; left: 0; top: 0; width: 100%; }
      #bill-preview-print-area .bill-copy {
        transform: none !important;
        width: 210mm !important;
        min-width: 210mm !important;
        height: auto;
        margin: 0 auto !important;
        padding: 20px !important;
        background: white !important;
        page-break-after: auto !important;
        break-after: auto !important;
        box-shadow: none !important;
        border: none !important;
      }
      #bill-preview-print-area .bill-copy > div:first-child {
        flex-direction: row !important;
        margin-bottom: 2rem !important;
        padding-bottom: 1.5rem !important;
      }
      #bill-preview-print-area .bill-copy h1 { font-size: 1.875rem !important; }
      #bill-preview-print-area .bill-copy h2 {
        font-size: 2.25rem !important;
        text-align: right !important;
      }
      #bill-preview-print-area .bill-copy .bill-logo {
        height: 5rem !important;
        width: 5rem !important;
      }
      #bill-preview-print-area .bill-copy .grid {
        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        gap: 2rem !important;
      }
      #bill-preview-print-area .bill-copy table { min-width: 100% !important; }
      #bill-preview-print-area .bill-copy > div:first-child > div:last-child {
        text-align: right !important;
        width: auto !important;
      }
    `,
  });

  useEffect(() => {
    loadBills();
    loadCustomers();
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setDraftCount(0);
      return;
    }
    try {
      setDraftCount(getBillDrafts(user.id).length);
    } catch (error) {
      console.error('Failed to count bill drafts:', error);
      toast.error('Could not load the saved bill draft count');
    }
  }, [user?.id]);

  useEffect(() => {
    try {
      const filters: BillListFilters = {
        searchQuery,
        selectedCompanies,
        filterFromDate,
        filterToDate,
        filterPaymentStatus,
      };
      sessionStorage.setItem(filterStorageKey, JSON.stringify(filters));
    } catch (error) {
      console.error('Failed to save bill list filters:', error);
      toast.error('Could not save bill filters for when you return to the list');
    }
  }, [filterStorageKey, searchQuery, selectedCompanies, filterFromDate, filterToDate, filterPaymentStatus]);

  const loadBills = async () => {
    try {
      const data = await getAllMyBills();
      setBills(data);
      setBillItems(await getBillItemsForBills(data.map((bill) => bill.id)));
    } catch (error) {
      console.error('Failed to load bills:', error);
      toast.error('Failed to load bill items for search');
    } finally {
      setLoading(false);
    }
  };

  const loadCustomers = async () => {
    try {
      const data = await getMyCustomers();
      setCustomers(data);
    } catch (error) {
      console.error('Failed to load customers:', error);
    }
  };

  // Filter and search bills
  const billItemsByBillId = useMemo(() => {
    const itemsByBillId = new Map<string, BillItem[]>();
    billItems.forEach((item) => {
      const items = itemsByBillId.get(item.bill_id) || [];
      items.push(item);
      itemsByBillId.set(item.bill_id, items);
    });
    return itemsByBillId;
  }, [billItems]);

  const searchSuggestions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];

    return bills.flatMap((bill) => (billItemsByBillId.get(bill.id) || [])
      .filter((item) =>
        [item.item_name, item.hsn_code, item.quantity, item.unit, item.unit_price, item.line_total]
          .some((value) => String(value ?? '').toLowerCase().includes(query)),
      )
      .map((item) => ({
        id: item.id,
        title: item.item_name,
        detail: `Qty ${item.quantity} ${item.unit} · Price ₹${Number(item.unit_price).toFixed(2)} · ${bill.bill_no}`,
        documentNumber: bill.bill_no,
      })))
      .slice(0, 8);
  }, [billItemsByBillId, bills, searchQuery]);

  const filteredBills = useMemo(() => {
    let filtered = bills;

    // Filter by selected companies
    if (selectedCompanies.length > 0) {
      filtered = filtered.filter(bill => selectedCompanies.includes(bill.customer_name));
    }

    if (filterPaymentStatus !== 'all') {
      filtered = filtered.filter(bill => bill.payment_status === filterPaymentStatus);
    }

    // Paid bills use payment_confirmed_at; other statuses use the bill date.
    if (filterFromDate) {
      filtered = filtered.filter(bill => {
        const filterDate = filterPaymentStatus === 'paid'
            || filterPaymentStatus === 'partially_paid'
          ? bill.payment_confirmed_at?.slice(0, 10)
          : bill.bill_date;
        return Boolean(filterDate && filterDate >= filterFromDate);
      });
    }
    if (filterToDate) {
      filtered = filtered.filter(bill => {
        const filterDate = filterPaymentStatus === 'paid'
            || filterPaymentStatus === 'partially_paid'
          ? bill.payment_confirmed_at?.slice(0, 10)
          : bill.bill_date;
        return Boolean(filterDate && filterDate <= filterToDate);
      });
    }

    // Search by bill number, customer name, or amount
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(bill =>
        bill.bill_no.toLowerCase().includes(query) ||
        bill.customer_name.toLowerCase().includes(query) ||
        bill.grand_total.toString().includes(query) ||
        (billItemsByBillId.get(bill.id) || []).some((item) =>
          [item.item_name, item.hsn_code, item.quantity, item.unit, item.unit_price, item.line_total]
            .some((value) => String(value ?? '').toLowerCase().includes(query)),
        )
      );
    }

    return filtered;
  }, [billItemsByBillId, bills, selectedCompanies, searchQuery, filterFromDate, filterToDate, filterPaymentStatus]);

  const billOverview = useMemo(() => {
    const totalBilled = bills.reduce((sum, bill) => sum + Number(bill.grand_total || 0), 0);
    const paidAmount = bills
      .filter((bill) => bill.payment_status === 'paid')
      .reduce((sum, bill) => sum + Number(bill.grand_total || 0), 0);
    const pendingAmount = totalBilled - paidAmount;
    return {
      totalBilled,
      paidAmount,
      pendingAmount,
      paidCount: bills.filter((bill) => bill.payment_status === 'paid').length,
      pendingCount: bills.filter((bill) => bill.payment_status !== 'paid').length,
    };
  }, [bills]);

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedCompanies([]);
    setFilterFromDate('');
    setFilterToDate('');
    setFilterPaymentStatus('all');
  };

  const handleOpenBillPreview = async (billId: string) => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewError('');
    setPreviewBill(null);
    setPreviewCompany(null);

    try {
      const [fullBill, company] = await Promise.all([getBillById(billId), getMyCompany()]);
      if (!fullBill || !company) throw new Error('Bill or company details are missing');
      const hasPremium = profile?.role === 'admin' ? true : await checkSubscriptionStatus();
      setPreviewBill(fullBill);
      setPreviewCompany(company);
      setPreviewWatermark(!hasPremium);
    } catch (error) {
      console.error('Failed to load mobile invoice preview:', error);
      setPreviewError('Could not load this invoice preview. Please try again.');
      toast.error('Could not load invoice preview');
    } finally {
      setPreviewLoading(false);
    }
  };

  const toggleCompany = (companyName: string) => {
    setSelectedCompanies(current =>
      current.includes(companyName)
        ? current.filter(company => company !== companyName)
        : [...current, companyName]
    );
  };

  const toggleExportCompany = (companyName: string) => {
    setExportCompanies(current =>
      current.includes(companyName)
        ? current.filter(company => company !== companyName)
        : [...current, companyName]
    );
  };

  const handlePaymentStatusChange = async (billId: string, status: 'pending' | 'paid' | 'unpaid') => {
    try {
      await updateBillPaymentStatus(billId, status);
      
      // If status changed to 'paid', send confirmation email
      if (status === 'paid') {
        const bill = bills.find(b => b.id === billId);
        if (bill?.customer_email) {
          try {
            const [fullBill, company] = await Promise.all([getBillById(bill.id), getMyCompany()]);
            if (!fullBill || !company) throw new Error('Bill or company details are missing for the email');
            const pdfBase64 = await createBillPdfBase64(fullBill, company);
            await supabase.functions.invoke('send-payment-email', {
              body: {
                type: 'confirmation',
                billId: bill.id,
                customerEmail: bill.customer_email,
                customerName: bill.customer_name,
                billNo: bill.bill_no,
                amount: bill.grand_total,
                companyName: company.company_name,
                pdfBase64,
                pdfFilename: `Bill_${bill.bill_no}.pdf`,
              },
            });
            toast.success('Payment status updated and confirmation email sent');
          } catch (emailError) {
            console.error('Failed to send confirmation email:', emailError);
            toast.success('Payment status updated (email notification failed)');
          }
        } else {
          toast.success('Payment status updated');
        }
      } else {
        toast.success('Payment status updated');
      }
      
      loadBills();
    } catch (error: any) {
      toast.error(error.message || 'Failed to update payment status');
    }
  };

  const handlePaymentDateChange = async (billId: string, paymentDate: string) => {
    if (!paymentDate) return;

    try {
      await updateBillPaymentStatus(billId, 'paid', paymentDate);
      await loadBills();
      toast.success('Payment date updated');
    } catch (error: any) {
      toast.error(error.message || 'Failed to update payment date');
    }
  };

  const handleExport = async () => {
    if (!startDate || !endDate) {
      toast.error('Please select both start and end dates');
      return;
    }

    if (new Date(startDate) > new Date(endDate)) {
      toast.error('Start date must be before end date');
      return;
    }

    setExportLoading(true);
    try {
      const billsInDateRange = exportPaymentStatus === 'paid'
        ? await getBillsByPaymentDateRange(startDate, endDate)
        : await getBillsByDateRange(startDate, endDate);
      const billsData = billsInDateRange.filter((bill) => {
        const matchesCompany = exportCompanies.length === 0 || exportCompanies.includes(bill.customer_name);
        const matchesPaymentStatus = exportPaymentStatus === 'all' || bill.payment_status === exportPaymentStatus;
        return matchesCompany && matchesPaymentStatus;
      });

      if (billsData.length === 0) {
        toast.info('No bills found for the selected export filters');
        setExportLoading(false);
        return;
      }

      // Get company details for the report header
      const { getMyCompany } = await import('@/db/api');
      const company = await getMyCompany();

      // Keep item rows separate, but merge bill-level fields across the bill's item rows.
      const exportData: Record<string, string | number>[] = [];
      const billMergeRanges: { start: number; end: number; columns: number[] }[] = [];
      let serialNumber = 1;

      billsData.forEach((bill) => {
        const items = bill.bill_items.length > 0 ? bill.bill_items : [{
          item_name: '-', hsn_code: '', quantity: 0, unit: '', unit_price: 0,
          cgst_amount: 0, sgst_amount: 0, igst_amount: 0, line_total: 0,
        }];
        const startRow = exportData.length;
        items.forEach((item: any) => {
          const basicAmount = Number(item.quantity || 0) * Number(item.unit_price || 0);
          exportData.push({
            'Sr. No': serialNumber++,
            'Party Name': bill.customer_name,
            'GST No.': bill.customer_gst_number || '',
            'Invoice No.': bill.bill_no,
            Date: new Date(bill.bill_date).toLocaleDateString('en-IN'),
            'HSN Code': item.hsn_code || '',
            Qty: Number(item.quantity || 0),
            Unit: item.unit || '',
            'Rate (₹)': Number(item.unit_price || 0).toFixed(2),
            'Basic Amt (₹)': basicAmount.toFixed(2),
            'Freight / Other Chrg (₹)': '0.00',
            'Total Basic Amt (₹)': Number(bill.subtotal || 0).toFixed(2),
            'GST %': '18%',
            'IGST (₹)': Number(bill.total_igst || 0).toFixed(2),
            'CGST (₹)': Number(bill.total_cgst || 0).toFixed(2),
            'SGST (₹)': Number(bill.total_sgst || 0).toFixed(2),
            'Total (₹)': Number(bill.grand_total || 0).toFixed(2),
          });
        });

        if (items.length > 1) {
          billMergeRanges.push({
            start: startRow,
            end: exportData.length - 1,
            columns: [1, 2, 3, 4, 11, 12, 13, 14, 15, 16],
          });
        }
      });

      // Create workbook
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([]);

      // Add title
      XLSX.utils.sheet_add_aoa(ws, [['BILL DETAILS REPORT']], { origin: 'A1' });
      
      // Add company name and date range
      XLSX.utils.sheet_add_aoa(ws, [[`Company: ${company?.company_name || 'N/A'}`]], { origin: 'A2' });
      XLSX.utils.sheet_add_aoa(ws, [[`GSTIN: ${company?.gst_number || 'N/A'}`]], { origin: 'A3' });
      XLSX.utils.sheet_add_aoa(ws, [[`Period: ${new Date(startDate).toLocaleDateString('en-IN')} to ${new Date(endDate).toLocaleDateString('en-IN')}`]], { origin: 'A4' });
      XLSX.utils.sheet_add_aoa(ws, [[`Companies: ${exportCompanies.length > 0 ? exportCompanies.join(', ') : 'All Companies'}`]], { origin: 'A5' });
      XLSX.utils.sheet_add_aoa(ws, [[`Payment Status: ${exportPaymentStatus === 'all' ? 'All' : exportPaymentStatus.toUpperCase()}`]], { origin: 'A6' });
      XLSX.utils.sheet_add_aoa(ws, [[`Generated on: ${new Date().toLocaleString('en-IN')}`]], { origin: 'A7' });
      
      // Add empty row
      XLSX.utils.sheet_add_aoa(ws, [['']], { origin: 'A8' });

      // Add data starting from row 9
      XLSX.utils.sheet_add_json(ws, exportData, { origin: 'A9' });

      // Merge bill-level values vertically across all item rows for that bill.
      billMergeRanges.forEach(({ start, end, columns }) => {
        columns.forEach((column) => {
          ws['!merges'] = ws['!merges'] || [];
          ws['!merges'].push({
            s: { r: 9 + start, c: column },
            e: { r: 9 + end, c: column },
          });
        });
      });

      // Set column widths
      ws['!cols'] = [
        { wch: 8 }, { wch: 28 }, { wch: 18 }, { wch: 16 }, { wch: 13 },
        { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 13 }, { wch: 16 },
        { wch: 22 }, { wch: 18 }, { wch: 10 }, { wch: 14 }, { wch: 14 },
        { wch: 14 }, { wch: 16 },
      ];

      // Merge cells for title
      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 16 } }, // Title row
        ...(ws['!merges'] || []),
      ];
      ws['!autofilter'] = { ref: `A9:Q${9 + exportData.length}` };
      ws['!freeze'] = { xSplit: 0, ySplit: 9 };

      // Add summary at the bottom
      const lastRow = 9 + exportData.length + 2;
      const totalBills = billsData.length;
      const totalAmount = billsData.reduce((sum, bill) => sum + bill.grand_total, 0);
      const totalCGST = billsData.reduce((sum, bill) => sum + bill.total_cgst, 0);
      const totalSGST = billsData.reduce((sum, bill) => sum + bill.total_sgst, 0);
      const totalIGST = billsData.reduce((sum, bill) => sum + (bill.total_igst || 0), 0);

      XLSX.utils.sheet_add_aoa(ws, [['SUMMARY']], { origin: `A${lastRow}` });
      XLSX.utils.sheet_add_aoa(ws, [[`Total Bills: ${totalBills}`]], { origin: `A${lastRow + 1}` });
      XLSX.utils.sheet_add_aoa(ws, [[`Total CGST: ₹${totalCGST.toFixed(2)}`]], { origin: `A${lastRow + 2}` });
      XLSX.utils.sheet_add_aoa(ws, [[`Total SGST: ₹${totalSGST.toFixed(2)}`]], { origin: `A${lastRow + 3}` });
      XLSX.utils.sheet_add_aoa(ws, [[`Total IGST: ₹${totalIGST.toFixed(2)}`]], { origin: `A${lastRow + 4}` });
      XLSX.utils.sheet_add_aoa(ws, [[`Total Amount: ₹${totalAmount.toFixed(2)}`]], { origin: `A${lastRow + 5}` });

      XLSX.utils.book_append_sheet(wb, ws, 'Bills Report');

      // Generate filename with date range
      const filename = `Bills_Report_${startDate}_to_${endDate}.xlsx`;

      // Download file
      XLSX.writeFile(wb, filename);

      toast.success(`Exported ${billsData.length} bills successfully`);
      setExportDialogOpen(false);
    } catch (error: any) {
      toast.error(error.message || 'Failed to export bills');
    } finally {
      setExportLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
          <Skeleton className="h-8 sm:h-9 w-32 sm:w-40 bg-muted" />
          <div className="flex gap-2 w-full sm:w-auto">
            <Skeleton className="h-9 sm:h-10 w-full sm:w-32 bg-muted" />
            <Skeleton className="h-9 sm:h-10 w-full sm:w-32 bg-muted" />
          </div>
        </div>
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-24 bg-muted" />
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full bg-muted" />
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="mb-1 text-sm font-medium text-primary">Sales / Billing</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Bills &amp; invoices</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track customer invoices, payments and due dates.</p>
        </div>
        <div className="flex flex-col xs:flex-row gap-2 w-full sm:w-auto">
          <Dialog open={exportDialogOpen} onOpenChange={setExportDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" className="w-full xs:w-auto">
                <Download className="mr-2 h-4 w-4" />
                <span className="hidden xs:inline">Export Bills</span>
                <span className="xs:hidden">Export</span>
              </Button>
            </DialogTrigger>
            <DialogContent className="w-[95vw] sm:w-full max-w-md">
              <DialogHeader>
                <DialogTitle className="text-lg sm:text-xl">Export Bills</DialogTitle>
                <DialogDescription className="text-sm">
                  Select a date range to export bills for GST filing
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="start-date" className="text-sm">From Date</Label>
                  <Input
                    id="start-date"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="text-sm"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="end-date" className="text-sm">To Date</Label>
                  <Input
                    id="end-date"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="text-sm"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Filter by Company</Label>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" className="w-full justify-between text-sm font-normal">
                        <span className="truncate">
                          {exportCompanies.length === 0
                            ? 'All Companies'
                            : `${exportCompanies.length} compan${exportCompanies.length === 1 ? 'y' : 'ies'} selected`}
                        </span>
                        <ChevronDown className="ml-2 h-4 w-4 shrink-0" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-56">
                      {customers.length === 0 ? (
                        <DropdownMenuCheckboxItem disabled>No companies available</DropdownMenuCheckboxItem>
                      ) : (
                        customers.map((customer) => (
                          <DropdownMenuCheckboxItem
                            key={customer.id}
                            checked={exportCompanies.includes(customer.company_name)}
                            onCheckedChange={() => toggleExportCompany(customer.company_name)}
                          >
                            {customer.company_name}
                          </DropdownMenuCheckboxItem>
                        ))
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="export-payment-status">Payment Status</Label>
                  <Select value={exportPaymentStatus} onValueChange={(value) => setExportPaymentStatus(value as typeof exportPaymentStatus)}>
                    <SelectTrigger id="export-payment-status" className="text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Bills</SelectItem>
                      <SelectItem value="paid">Paid Bills</SelectItem>
                      <SelectItem value="pending">Pending Bills</SelectItem>
                      <SelectItem value="unpaid">Unpaid Bills</SelectItem>
                      <SelectItem value="partially_paid">Partially Paid Bills</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button onClick={handleExport} disabled={exportLoading} className="w-full">
                  {exportLoading ? 'Exporting...' : 'Export to Excel'}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
          <Button onClick={() => navigate('/bills/create')} className="w-full rounded-lg bg-amber-400 font-semibold text-slate-950 hover:bg-amber-300 xs:w-auto">
            <Plus className="mr-2 h-4 w-4" />
            <span className="hidden xs:inline">Create Bill</span>
            <span className="xs:hidden">Create</span>
          </Button>
        </div>
      </div>

      <section aria-label="Billing overview" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <BillMetricCard
          title="Total bills"
          value={bills.length.toLocaleString('en-IN')}
          detail={`${billOverview.pendingCount} awaiting payment`}
          icon={<FileText className="h-5 w-5" />}
          color="teal"
        />
        <BillMetricCard
          title="Total billed"
          value={formatCurrency(billOverview.totalBilled)}
          detail="Value of all invoices"
          icon={<CircleDollarSign className="h-5 w-5" />}
          color="blue"
        />
        <BillMetricCard
          title="Payments received"
          value={formatCurrency(billOverview.paidAmount)}
          detail={`${billOverview.paidCount} bills paid`}
          icon={<WalletCards className="h-5 w-5" />}
          color="pink"
        />
        <BillMetricCard
          title="Pending amount"
          value={formatCurrency(billOverview.pendingAmount)}
          detail="Outstanding from customers"
          icon={<Clock3 className="h-5 w-5" />}
          color="amber"
        />
      </section>

      {/* Search and Filter Section */}
      <Card className="border-border/70 shadow-sm">
        <CardHeader className="space-y-1 px-4 pb-3 pt-5 sm:px-6">
          <CardTitle className="text-lg tracking-tight">Find an invoice</CardTitle>
          <CardDescription>Search by invoice, customer, product, or payment status. Filter by company and date.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 px-4 pb-5 sm:px-6 sm:pb-6">
          <button
            type="button"
            onClick={() => navigate('/bills/drafts')}
            className="group flex w-full items-center gap-3 rounded-xl border border-primary/15 bg-primary/[0.04] px-3 py-3 text-left transition-colors hover:bg-primary/[0.08] sm:px-4"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <FileText className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Bill drafts</span>
              <span className="block text-sm text-muted-foreground">Continue an unfinished bill</span>
            </span>
            <span className="rounded-full bg-primary px-3 py-1 text-sm font-semibold tabular-nums text-primary-foreground">
              {draftCount}
            </span>
          </button>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {/* Search Input */}
            <div className="min-w-0">
              <DocumentSearchInput
                id="search"
                label="Search Bills"
                placeholder="Bill, customer, product, qty, price..."
                value={searchQuery}
                suggestions={searchSuggestions}
                onChange={setSearchQuery}
              />
            </div>

            {/* Company Filter */}
            <div className="min-w-0">
              <Label htmlFor="company-filter" className="text-xs sm:text-sm mb-2 block">Filter by Company</Label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button id="company-filter" variant="outline" className="w-full justify-between text-sm font-normal">
                    <span className="truncate">
                      {selectedCompanies.length === 0
                        ? 'All Companies'
                        : `${selectedCompanies.length} compan${selectedCompanies.length === 1 ? 'y' : 'ies'} selected`}
                    </span>
                    <ChevronDown className="ml-2 h-4 w-4 shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-56">
                  {customers.length === 0 ? (
                    <DropdownMenuCheckboxItem disabled>No companies available</DropdownMenuCheckboxItem>
                  ) : (
                    customers.map((customer) => (
                      <DropdownMenuCheckboxItem
                        key={customer.id}
                        checked={selectedCompanies.includes(customer.company_name)}
                        onCheckedChange={() => toggleCompany(customer.company_name)}
                      >
                        {customer.company_name}
                      </DropdownMenuCheckboxItem>
                    ))
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <div className="min-w-0">
              <Label htmlFor="filter-from-date" className="text-xs sm:text-sm mb-2 block">
                {filterPaymentStatus === 'paid' ? 'Paid From Date' : 'From Date'}
              </Label>
              <Input
                id="filter-from-date"
                type="date"
                value={filterFromDate}
                max={filterToDate || undefined}
                onChange={(e) => setFilterFromDate(e.target.value)}
                className="text-sm"
              />
            </div>

            <div className="min-w-0">
              <Label htmlFor="filter-to-date" className="text-xs sm:text-sm mb-2 block">
                {filterPaymentStatus === 'paid' ? 'Paid To Date' : 'To Date'}
              </Label>
              <Input
                id="filter-to-date"
                type="date"
                value={filterToDate}
                min={filterFromDate || undefined}
                onChange={(e) => setFilterToDate(e.target.value)}
                className="text-sm"
              />
            </div>

            <div className="min-w-0">
              <Label htmlFor="filter-payment-status" className="text-xs sm:text-sm mb-2 block">Payment Status</Label>
              <Select value={filterPaymentStatus} onValueChange={(value) => setFilterPaymentStatus(value as typeof filterPaymentStatus)}>
                <SelectTrigger id="filter-payment-status" className="text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Bills</SelectItem>
                  <SelectItem value="paid">Paid Bills</SelectItem>
                  <SelectItem value="pending">Pending Bills</SelectItem>
                  <SelectItem value="unpaid">Unpaid Bills</SelectItem>
                  <SelectItem value="partially_paid">Partially Paid Bills</SelectItem>
                </SelectContent>
              </Select>
            </div>

          </div>

          {(searchQuery || selectedCompanies.length > 0 || filterFromDate || filterToDate || filterPaymentStatus !== 'all') && (
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={handleClearFilters}>
                <X className="mr-2 h-4 w-4" />
                Clear filters
              </Button>
            </div>
          )}

          {/* Results Count */}
          {(searchQuery || selectedCompanies.length > 0 || filterFromDate || filterToDate || filterPaymentStatus !== 'all') && (
            <div className="mt-3 sm:mt-4">
              <p className="text-xs sm:text-sm text-muted-foreground">
                Showing {filteredBills.length} of {bills.length} bills
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bills Table */}
      <Card className="overflow-hidden">
        <CardHeader className="border-b px-4 py-4 sm:px-6">
          <CardTitle className="text-lg">Invoice register</CardTitle>
          <CardDescription>
            Showing {filteredBills.length} {filteredBills.length === 1 ? 'invoice' : 'invoices'}
            {filterPaymentStatus !== 'all' ? ` · ${filterPaymentStatus}` : ''}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5">
          {filteredBills.length === 0 ? (
            <div className="rounded-xl border border-dashed py-12 text-center">
              <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <FileText className="h-6 w-6 text-muted-foreground" />
              </span>
              <p className="mb-1 text-sm font-semibold">
                {bills.length === 0 ? 'No bills created yet' : 'No bills match your search criteria'}
              </p>
              <p className="mb-4 text-sm text-muted-foreground">
                {bills.length === 0 ? 'Create your first invoice to start tracking sales.' : 'Try adjusting your search or filters.'}
              </p>
              {bills.length === 0 ? (
                <Button onClick={() => navigate('/bills/create')} className="rounded-lg bg-amber-400 font-semibold text-slate-950 hover:bg-amber-300">
                  <Plus className="h-4 w-4" /> Create your first bill
                </Button>
              ) : (
                <Button onClick={handleClearFilters} variant="outline">
                  Clear Filters
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-2.5 md:hidden">
                <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">{filteredBills.length} invoices</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(filteredBills.reduce((total, bill) => total + Number(bill.grand_total || 0), 0))}
                  </span>
                </div>
                {filteredBills.map((bill) => (
                  <article key={bill.id} className="space-y-2.5 rounded-lg border bg-card p-3 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <button
                          type="button"
                          className="break-words text-left text-sm font-semibold text-primary hover:underline"
                          onClick={() => void handleOpenBillPreview(bill.id)}
                        >
                          {bill.bill_no}
                        </button>
                        <p className="text-[11px] text-muted-foreground">
                          {new Date(bill.bill_date).toLocaleDateString('en-IN')}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold tabular-nums">{formatCurrency(Number(bill.grand_total || 0))}</p>
                        <p className="text-[11px] text-muted-foreground">
                          GST {formatCurrency(Number(bill.total_cgst || 0) + Number(bill.total_sgst || 0) + Number(bill.total_igst || 0))}
                        </p>
                        {bill.payment_status === 'partially_paid' && (
                          <p className="text-[10px] text-muted-foreground">
                            {formatCurrency(Number(bill.amount_paid || 0))} paid · {formatCurrency(Math.max(0, Number(bill.grand_total || 0) - Number(bill.amount_paid || 0)))} due
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex min-w-0 items-center gap-2 border-t pt-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-teal-100 text-[10px] font-bold text-teal-800 dark:bg-teal-950 dark:text-teal-200">
                        {bill.customer_name.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0 break-words text-xs font-medium">{bill.customer_name}</span>
                    </div>
                    <div className="grid gap-2 border-t pt-2.5 sm:grid-cols-2">
                      <div className="min-w-0 space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Payment status</Label>
                        <Select
                          value={bill.payment_status}
                          onValueChange={(value) => handlePaymentStatusChange(bill.id, value as 'pending' | 'paid' | 'unpaid')}
                        >
                          <SelectTrigger className={`h-9 w-full text-xs ${
                            bill.payment_status === 'paid'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : bill.payment_status === 'pending'
                                ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                                : bill.payment_status === 'partially_paid'
                                  ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300'
                                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                          }`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pending">Pending</SelectItem>
                            <SelectItem value="paid">Paid</SelectItem>
                            <SelectItem value="unpaid">Unpaid</SelectItem>
                            <SelectItem value="partially_paid" disabled>Partially paid · record allocations in Ledger</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Paid date</Label>
                        {bill.payment_status === 'paid' ? (
                          <Input
                            type="date"
                            value={bill.payment_confirmed_at?.slice(0, 10) || ''}
                            onChange={(event) => handlePaymentDateChange(bill.id, event.target.value)}
                            className="h-9 text-xs"
                            aria-label={`Paid date for bill ${bill.bill_no}`}
                          />
                        ) : bill.payment_status === 'partially_paid' && bill.payment_confirmed_at ? (
                          <p className="flex h-9 items-center text-xs text-muted-foreground">
                            {new Date(`${bill.payment_confirmed_at.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN')}
                          </p>
                        ) : (
                          <p className="flex h-9 items-center text-xs text-muted-foreground">Not paid</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t pt-2 text-[11px]">
                      <span className="text-muted-foreground">Reminder</span>
                      <span className="font-medium">
                        {bill.payment_reminder === 'none' ? 'None' :
                          bill.payment_reminder === 'now' ? 'Now' :
                            bill.payment_reminder === '7_days' ? '7 Days' :
                              bill.payment_reminder === '30_days' ? '30 Days' :
                                bill.payment_reminder === '45_days' ? '45 Days' :
                                  bill.payment_reminder === '90_days' ? '90 Days' : 'None'}
                      </span>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => void handleOpenBillPreview(bill.id)}
                      className="h-9 w-full rounded-md text-xs"
                    >
                      <Eye className="mr-2 h-4 w-4" />
                      View invoice
                    </Button>
                  </article>
                ))}
              </div>

              <div className="hidden overflow-x-auto rounded-lg border md:block">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="whitespace-nowrap">Invoice</TableHead>
                    <TableHead className="whitespace-nowrap">Date</TableHead>
                    <TableHead className="whitespace-nowrap">Customer</TableHead>
                    <TableHead className="whitespace-nowrap text-right">Amount</TableHead>
                    <TableHead className="whitespace-nowrap text-right">GST</TableHead>
                    <TableHead className="whitespace-nowrap">Payment status</TableHead>
                    <TableHead className="whitespace-nowrap">Paid date</TableHead>
                    <TableHead className="whitespace-nowrap">Reminder</TableHead>
                    <TableHead className="whitespace-nowrap text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredBills.map((bill) => (
                    <TableRow key={bill.id} className="transition-colors hover:bg-muted/30">
                      <TableCell className="whitespace-nowrap">
                        <button
                          type="button"
                          className="font-semibold text-primary hover:underline"
                          onClick={() => navigate(`/bills/${bill.id}`)}
                        >
                          {bill.bill_no}
                        </button>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{new Date(bill.bill_date).toLocaleDateString('en-IN')}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-100 text-[11px] font-bold text-teal-800 dark:bg-teal-950 dark:text-teal-200">
                            {bill.customer_name.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="font-medium">{bill.customer_name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <span className="font-semibold">{formatCurrency(Number(bill.grand_total || 0))}</span>
                        {Number(bill.amount_paid || 0) > 0 && bill.payment_status === 'partially_paid' && (
                          <span className="mt-1 block text-[11px] font-normal text-muted-foreground">
                            {formatCurrency(Number(bill.amount_paid))} paid · {formatCurrency(Math.max(0, Number(bill.grand_total || 0) - Number(bill.amount_paid)))} due
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right text-sm text-muted-foreground">{formatCurrency(Number(bill.total_cgst || 0) + Number(bill.total_sgst || 0) + Number(bill.total_igst || 0))}</TableCell>
                      <TableCell>
                        <Select
                          value={bill.payment_status}
                          onValueChange={(value) => handlePaymentStatusChange(bill.id, value as 'pending' | 'paid' | 'unpaid')}
                        >
                          <SelectTrigger className={`h-9 w-32 text-xs ${
                            bill.payment_status === 'paid'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : bill.payment_status === 'pending'
                                ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                                : bill.payment_status === 'partially_paid'
                                  ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300'
                                : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                          }`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pending">
                              <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800 text-xs">
                                Pending
                              </Badge>
                            </SelectItem>
                            <SelectItem value="paid">
                              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800 text-xs">
                                Paid
                              </Badge>
                            </SelectItem>
                            <SelectItem value="unpaid">
                              <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-800 text-xs">
                                Unpaid
                              </Badge>
                            </SelectItem>
                            <SelectItem value="partially_paid" disabled>
                              <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-800 text-xs">
                                Partially paid · record allocations in Ledger
                              </Badge>
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                        {bill.payment_status === 'paid' ? (
                          <Input
                            type="date"
                            value={bill.payment_confirmed_at?.slice(0, 10) || ''}
                            onChange={(event) => handlePaymentDateChange(bill.id, event.target.value)}
                            className="h-9 w-36 text-xs"
                            aria-label={`Paid date for bill ${bill.bill_no}`}
                          />
                        ) : bill.payment_status === 'partially_paid' && bill.payment_confirmed_at ? (
                          new Date(`${bill.payment_confirmed_at.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN')
                        ) : '-'}
                      </TableCell>
                      <TableCell>
                        <span className="whitespace-nowrap text-xs text-muted-foreground">
                          {bill.payment_reminder === 'none' ? 'None' : 
                           bill.payment_reminder === 'now' ? 'Now' :
                           bill.payment_reminder === '7_days' ? '7 Days' :
                           bill.payment_reminder === '30_days' ? '30 Days' :
                           bill.payment_reminder === '45_days' ? '45 Days' :
                           bill.payment_reminder === '90_days' ? '90 Days' : 'None'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button 
                          variant="outline" 
                          size="sm" 
                          onClick={() => navigate(`/bills/${bill.id}`)}
                          className="h-9 rounded-lg px-3 text-xs"
                        >
                          View
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="border-t-2 bg-muted/30 font-bold">
                    <TableCell colSpan={3}>TOTAL ({filteredBills.length} bills)</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {formatCurrency(filteredBills.reduce((total, bill) => total + Number(bill.grand_total || 0), 0))}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {formatCurrency(filteredBills.reduce((total, bill) => total + Number(bill.total_cgst || 0) + Number(bill.total_sgst || 0) + Number(bill.total_igst || 0), 0))}
                    </TableCell>
                    <TableCell colSpan={4} />
                  </TableRow>
                </TableBody>
              </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent
          showCloseButton={false}
          className="top-auto bottom-0 flex h-[92dvh] max-h-[92dvh] w-full max-w-none translate-y-0 flex-col gap-0 overflow-hidden rounded-t-2xl rounded-b-none p-0 sm:bottom-auto sm:top-[50%] sm:h-auto sm:max-h-[90vh] sm:w-[calc(100%-2rem)] sm:max-w-3xl sm:translate-y-[-50%] sm:rounded-xl"
        >
          <DialogHeader className="shrink-0 border-b px-4 py-3 pr-12 text-left sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <DialogTitle className="text-base font-semibold sm:text-lg">Invoice preview</DialogTitle>
                <DialogDescription className="mt-1 truncate text-xs">
                  {previewBill ? `Bill ${previewBill.bill_no}` : 'Review the original invoice copy'}
                </DialogDescription>
              </div>
              {previewBill && <Badge variant="outline" className="shrink-0 text-[10px]">ORIGINAL</Badge>}
            </div>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto bg-muted/40">
            {previewLoading ? (
              <div className="space-y-3 p-4 sm:p-6">
                <Skeleton className="h-8 w-40" />
                <Skeleton className="h-[50vh] w-full" />
              </div>
            ) : previewError ? (
              <div className="px-4 py-12 text-center sm:px-6">
                <p className="font-medium">Invoice preview unavailable</p>
                <p className="mt-1 text-sm text-muted-foreground">{previewError}</p>
              </div>
            ) : previewBill && previewCompany ? (
              <div className="flex min-h-full items-start justify-center p-1 sm:p-3">
                <div
                  id="bill-preview-print-area"
                  ref={previewPrintRef}
                  className="bill-preview-container w-full bg-white shadow-sm"
                >
                  <style>{`
                    @media screen and (max-width: 767px) {
                      .bill-preview-container {
                        position: relative;
                        overflow: hidden;
                        width: min(100%, 360px) !important;
                        aspect-ratio: 210 / 297;
                        height: auto !important;
                      }
                      .bill-preview-container .bill-copy {
                        position: absolute;
                        top: 0;
                        left: 50%;
                        transform-origin: top center;
                        transform: translateX(-50%) scale(0.42);
                        width: 210mm !important;
                        min-width: 210mm !important;
                        flex: none;
                        margin-bottom: 0 !important;
                        padding: 34px 48px 24px !important;
                      }
                      .bill-preview-container .bill-copy * { max-width: none !important; }
                      .bill-preview-container .bill-copy > div:first-child {
                        flex-direction: row !important;
                        align-items: flex-start !important;
                        justify-content: space-between !important;
                      }
                      .bill-preview-container .bill-copy > div:first-child > div:last-child {
                        text-align: right !important;
                        width: auto !important;
                      }
                      .bill-preview-container .bill-copy h1 { font-size: 1.875rem !important; }
                      .bill-preview-container .bill-copy h2 { font-size: 2.25rem !important; }
                      .bill-preview-container .bill-copy .bill-logo {
                        height: 5rem !important;
                        width: 5rem !important;
                      }
                      .bill-preview-container .bill-copy .grid {
                        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
                      }
                      .bill-preview-container .bill-copy table {
                        width: 100% !important;
                        font-size: 0.875rem !important;
                      }
                    }
                    .bill-preview-container .bill-copy > div:first-child {
                      flex-direction: row !important;
                      margin-bottom: 2rem !important;
                      padding-bottom: 1.5rem !important;
                    }
                    .bill-preview-container .bill-copy h1 { font-size: 1.875rem !important; }
                    .bill-preview-container .bill-copy h2 {
                      font-size: 2.25rem !important;
                      text-align: right !important;
                    }
                    .bill-preview-container .bill-copy .bill-logo {
                      height: 5rem !important;
                      width: 5rem !important;
                    }
                    .bill-preview-container .bill-copy .grid {
                      grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
                      gap: 2rem !important;
                    }
                    .bill-preview-container .bill-copy table { min-width: 100% !important; }
                    .bill-preview-container .bill-copy > div:has(> div > .space-y-2) {
                      justify-content: flex-end !important;
                    }
                    .bill-preview-container .bill-copy > div > div.w-full { width: 20rem !important; }
                    .bill-preview-container .bill-copy > div:first-child > div:last-child {
                      text-align: right !important;
                      width: auto !important;
                    }
                  `}</style>
                  <BillCopy bill={previewBill} company={previewCompany} copyType="ORIGINAL" />
                  {previewWatermark && <Watermark type="bill" />}
                </div>
              </div>
            ) : null}
          </div>

          {previewBill && previewCompany && !previewLoading && !previewError && (
            <div
              className="shrink-0 border-t bg-background p-3 sm:px-6"
              style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
            >
              <Button onClick={handlePrintPreview} className="h-11 w-full font-semibold">
                <Printer className="mr-2 h-4 w-4" />
                Print invoice
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BillMetricCard({
  title,
  value,
  detail,
  icon,
  color,
}: {
  title: string;
  value: string;
  detail: string;
  icon: ReactNode;
  color: 'teal' | 'blue' | 'pink' | 'amber';
}) {
  const colorStyles = {
    teal: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200',
    blue: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
    pink: 'bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-200',
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
  };

  return (
    <Card>
      <CardContent className="flex items-start justify-between p-5">
        <div>
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
          <p className="mt-3 text-2xl font-bold tracking-tight">{value}</p>
          <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        </div>
        <span className={`rounded-lg p-2.5 ${colorStyles[color]}`}>{icon}</span>
      </CardContent>
    </Card>
  );
}
