import { ChevronDown, CircleDollarSign, Clock3, Download, FileText, Plus, WalletCards, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
import { getMyPurchaseOrders, getMySuppliers, getPurchaseOrderItemsForOrders, getPurchaseOrdersByDateRange, updatePurchaseOrderPaymentStatus } from '@/db/api';
import type { PurchaseOrder, PurchaseOrderItem, Supplier } from '@/types';
import DocumentSearchInput from '@/components/common/DocumentSearchInput';

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(amount);

function PurchaseMetricCard({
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

export default function PurchaseOrderListPage() {
  const [pos, setPOs] = useState<PurchaseOrder[]>([]);
  const [poItems, setPOItems] = useState<PurchaseOrderItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportLoading, setExportLoading] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSuppliers, setSelectedSuppliers] = useState<string[]>([]);
  const [paymentStatus, setPaymentStatus] = useState<'all' | 'paid' | 'unpaid' | 'partially_paid'>('all');
  const navigate = useNavigate();

  useEffect(() => {
    loadPOs();
    loadSuppliers();
  }, []);

  const loadPOs = async () => {
    try {
      const data = await getMyPurchaseOrders();
      setPOs(data);
      setPOItems(await getPurchaseOrderItemsForOrders(data.map((po) => po.id)));
    } catch (error) {
      console.error('Failed to load purchase orders:', error);
      toast.error('Failed to load purchase order items for search');
    } finally {
      setLoading(false);
    }
  };

  const loadSuppliers = async () => {
    try {
      const data = await getMySuppliers();
      setSuppliers(data);
    } catch (error) {
      console.error('Failed to load suppliers:', error);
    }
  };

  const poItemsByOrderId = useMemo(() => {
    const itemsByOrderId = new Map<string, PurchaseOrderItem[]>();
    poItems.forEach((item) => {
      const items = itemsByOrderId.get(item.po_id) || [];
      items.push(item);
      itemsByOrderId.set(item.po_id, items);
    });
    return itemsByOrderId;
  }, [poItems]);

  const searchSuggestions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];

    return pos.flatMap((po) => (poItemsByOrderId.get(po.id) || [])
      .filter((item) =>
        [item.item_name, item.hsn_code, item.quantity, item.unit_price, item.line_total]
          .some((value) => String(value ?? '').toLowerCase().includes(query)),
      )
      .map((item) => ({
        id: item.id,
        title: item.item_name,
        detail: `Qty ${item.quantity} · Price ₹${Number(item.unit_price).toFixed(2)} · ${po.po_no}`,
        documentNumber: po.po_no,
      })))
      .slice(0, 8);
  }, [poItemsByOrderId, pos, searchQuery]);

  // Filter and search purchase orders
  const filteredPOs = useMemo(() => {
    let filtered = pos;

    // Filter by selected suppliers
    if (selectedSuppliers.length > 0) {
      filtered = filtered.filter(po => selectedSuppliers.includes(po.supplier_name));
    }

    if (paymentStatus !== 'all') {
      filtered = filtered.filter(po => (po.payment_status || 'unpaid') === paymentStatus);
    }

    // Filter by inclusive purchase order date range. po_date is stored as YYYY-MM-DD.
    if (filterFromDate) {
      filtered = filtered.filter(po => po.po_date >= filterFromDate);
    }
    if (filterToDate) {
      filtered = filtered.filter(po => po.po_date <= filterToDate);
    }

    // Search by PO number, invoice number, supplier name, or amount
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(po =>
        po.po_no.toLowerCase().includes(query) ||
        (po.invoice_no && po.invoice_no.toLowerCase().includes(query)) ||
        po.supplier_name.toLowerCase().includes(query) ||
        po.grand_total.toString().includes(query) ||
        (poItemsByOrderId.get(po.id) || []).some((item) =>
          [item.item_name, item.hsn_code, item.quantity, item.unit_price, item.line_total]
            .some((value) => String(value ?? '').toLowerCase().includes(query)),
        )
      );
    }

    return filtered;
  }, [poItemsByOrderId, pos, selectedSuppliers, paymentStatus, searchQuery, filterFromDate, filterToDate]);

  const purchaseOverview = useMemo(() => {
    const totalAmount = pos.reduce((sum, po) => sum + Number(po.grand_total || 0), 0);
    const paidAmount = pos.reduce(
      (sum, po) => sum + Number(po.amount_paid ?? (po.payment_status === 'paid' ? po.grand_total : 0)),
      0,
    );
    return {
      totalAmount,
      paidAmount,
      outstandingAmount: pos.reduce(
        (sum, po) => sum + Math.max(0, Number(po.grand_total || 0) - Number(po.amount_paid ?? (po.payment_status === 'paid' ? po.grand_total : 0))),
        0,
      ),
      paidCount: pos.filter((po) => po.payment_status === 'paid').length,
      pendingCount: pos.filter((po) => po.payment_status !== 'paid').length,
    };
  }, [pos]);

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedSuppliers([]);
    setPaymentStatus('all');
    setFilterFromDate('');
    setFilterToDate('');
  };

  const toggleSupplier = (supplierName: string) => {
    setSelectedSuppliers(current =>
      current.includes(supplierName)
        ? current.filter(supplier => supplier !== supplierName)
        : [...current, supplierName]
    );
  };

  const handlePaymentStatusChange = async (poId: string, paymentStatus: 'paid' | 'unpaid') => {
    try {
      await updatePurchaseOrderPaymentStatus(poId, paymentStatus);
      await loadPOs();
      toast.success('Payment status updated');
    } catch (error: any) {
      toast.error(error.message || 'Failed to update payment status');
    }
  };

  const handlePaymentDateChange = async (poId: string, paymentDate: string) => {
    if (!paymentDate) return;

    try {
      await updatePurchaseOrderPaymentStatus(poId, 'paid', paymentDate);
      await loadPOs();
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
      let posData = await getPurchaseOrdersByDateRange(startDate, endDate);
      if (selectedSuppliers.length > 0) {
        posData = posData.filter(po => selectedSuppliers.includes(po.supplier_name));
      }
      if (paymentStatus !== 'all') {
        posData = posData.filter(po => (po.payment_status || 'unpaid') === paymentStatus);
      }
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        posData = posData.filter(po =>
          po.po_no.toLowerCase().includes(query) ||
          (po.invoice_no && po.invoice_no.toLowerCase().includes(query)) ||
          po.supplier_name.toLowerCase().includes(query) ||
          po.grand_total.toString().includes(query) ||
          po.purchase_order_items.some((item) =>
            [item.item_name, item.hsn_code, item.quantity, item.unit_price, item.line_total]
              .some((value) => String(value ?? '').toLowerCase().includes(query)),
          )
        );
      }

      if (posData.length === 0) {
        toast.info('No purchase orders found in the selected date range');
        setExportLoading(false);
        return;
      }

      // Get company details for the report header
      const { getMyCompany } = await import('@/db/api');
      const company = await getMyCompany();

      // Keep item rows separate, but merge PO-level fields across the PO's item rows.
      const exportData: Record<string, string | number>[] = [];
      const poMergeRanges: { start: number; end: number; columns: number[] }[] = [];
      let serialNumber = 1;

      posData.forEach((po) => {
        const items = po.purchase_order_items.length > 0 ? po.purchase_order_items : [{
          item_name: '-', hsn_code: '', quantity: 0, unit_price: 0,
          cgst_amount: 0, sgst_amount: 0, igst_amount: 0, line_total: 0,
        }];
        const startRow = exportData.length;

        items.forEach((item: any) => {
          const basicAmount = Number(item.quantity || 0) * Number(item.unit_price || 0);
          exportData.push({
            'Sr. No': serialNumber++,
            'Party Name': po.supplier_name,
            'GST No.': po.supplier_gst_number || '',
            'Invoice No.': po.invoice_no || po.po_no,
            Date: new Date(po.po_date).toLocaleDateString('en-IN'),
            'HSN Code': item.hsn_code || '',
            Qty: Number(item.quantity || 0),
            Unit: item.unit || 'Nos',
            'Rate (₹)': Number(item.unit_price || 0).toFixed(2),
            'Basic Amt (₹)': basicAmount.toFixed(2),
            'Freight / Other Chrg (₹)': '0.00',
            'Total Basic Amt (₹)': Number(po.subtotal || 0).toFixed(2),
            'GST %': '18%',
            'IGST (₹)': Number(po.total_igst || 0).toFixed(2),
            'CGST (₹)': Number(po.total_cgst || 0).toFixed(2),
            'SGST (₹)': Number(po.total_sgst || 0).toFixed(2),
            'Total (₹)': Number(po.grand_total || 0).toFixed(2),
          });
        });

        if (items.length > 1) {
          poMergeRanges.push({
            start: startRow,
            end: exportData.length - 1,
            columns: [1, 2, 3, 4, 10, 11, 12, 13, 14, 15, 16],
          });
        }
      });

      // Create workbook
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([]);

      // Add title
      XLSX.utils.sheet_add_aoa(ws, [['PURCHASE DETAILS REPORT']], { origin: 'A1' });
      
      // Add company name and date range
      XLSX.utils.sheet_add_aoa(ws, [[`Company: ${company?.company_name || 'N/A'}`]], { origin: 'A2' });
      XLSX.utils.sheet_add_aoa(ws, [[`GSTIN: ${company?.gst_number || 'N/A'}`]], { origin: 'A3' });
      XLSX.utils.sheet_add_aoa(ws, [[`Period: ${new Date(startDate).toLocaleDateString('en-IN')} to ${new Date(endDate).toLocaleDateString('en-IN')}`]], { origin: 'A4' });
      XLSX.utils.sheet_add_aoa(ws, [[`Generated on: ${new Date().toLocaleString('en-IN')}`]], { origin: 'A5' });
      
      // Add empty row
      XLSX.utils.sheet_add_aoa(ws, [['']], { origin: 'A6' });

      // Add data starting from row 7
      XLSX.utils.sheet_add_json(ws, exportData, { origin: 'A7' });

      poMergeRanges.forEach(({ start, end, columns }) => {
        columns.forEach((column) => {
          ws['!merges'] = ws['!merges'] || [];
          ws['!merges'].push({
            s: { r: 7 + start, c: column },
            e: { r: 7 + end, c: column },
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
      ws['!autofilter'] = { ref: `A7:Q${7 + exportData.length}` };
      ws['!freeze'] = { xSplit: 0, ySplit: 7 };

      // Add summary at the bottom
      const lastRow = 7 + exportData.length + 2;
      const totalPOs = posData.length;
      const totalAmount = posData.reduce((sum, po) => sum + po.grand_total, 0);
      const totalCGST = posData.reduce((sum, po) => sum + po.total_cgst, 0);
      const totalSGST = posData.reduce((sum, po) => sum + po.total_sgst, 0);

      XLSX.utils.sheet_add_aoa(ws, [['SUMMARY']], { origin: `A${lastRow}` });
      XLSX.utils.sheet_add_aoa(ws, [[`Total Purchase Orders: ${totalPOs}`]], { origin: `A${lastRow + 1}` });
      XLSX.utils.sheet_add_aoa(ws, [[`Total CGST: ₹${totalCGST.toFixed(2)}`]], { origin: `A${lastRow + 2}` });
      XLSX.utils.sheet_add_aoa(ws, [[`Total SGST: ₹${totalSGST.toFixed(2)}`]], { origin: `A${lastRow + 3}` });
      XLSX.utils.sheet_add_aoa(ws, [[`Total Amount: ₹${totalAmount.toFixed(2)}`]], { origin: `A${lastRow + 4}` });

      XLSX.utils.book_append_sheet(wb, ws, 'Purchase Orders Report');

      // Generate filename with date range
      const filename = `Purchase_Orders_Report_${startDate}_to_${endDate}.xlsx`;

      // Download file
      XLSX.writeFile(wb, filename);

      toast.success(`Exported ${posData.length} purchase orders successfully`);
      setExportDialogOpen(false);
    } catch (error: any) {
      toast.error(error.message || 'Failed to export purchase orders');
    } finally {
      setExportLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1500px] space-y-4 sm:space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <Skeleton className="h-4 w-36 bg-muted" />
            <Skeleton className="h-9 w-48 bg-muted" />
            <Skeleton className="h-4 w-72 bg-muted" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-10 w-32 bg-muted" />
            <Skeleton className="h-10 w-44 bg-muted" />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((item) => <Skeleton key={item} className="h-28 bg-muted" />)}
        </div>
        <Skeleton className="h-36 bg-muted" />
        <Skeleton className="h-80 bg-muted" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="mb-1 text-sm font-medium text-primary">Purchases / Suppliers</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Purchase orders</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track supplier invoices, payments and due dates.</p>
        </div>
        <div className="flex w-full flex-col gap-2 xs:flex-row sm:w-auto">
          <Dialog open={exportDialogOpen} onOpenChange={setExportDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" className="w-full xs:w-auto">
                <Download className="mr-2 h-4 w-4" />
                <span className="hidden xs:inline">Export POs</span>
                <span className="xs:hidden">Export</span>
              </Button>
            </DialogTrigger>
            <DialogContent className="w-[95vw] sm:w-full max-w-md">
              <DialogHeader>
                <DialogTitle className="text-lg sm:text-xl">Export Purchase Orders</DialogTitle>
                <DialogDescription className="text-sm">
                  Select a date range to export purchase orders for GST filing
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="export-company" className="text-sm">Filter by Company</Label>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button id="export-company" variant="outline" className="w-full justify-between text-sm font-normal">
                        <span className="truncate">
                          {selectedSuppliers.length === 0
                            ? 'All Companies'
                            : `${selectedSuppliers.length} compan${selectedSuppliers.length === 1 ? 'y' : 'ies'} selected`}
                        </span>
                        <ChevronDown className="ml-2 h-4 w-4 shrink-0" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-56">
                      {suppliers.length === 0 ? (
                        <DropdownMenuCheckboxItem disabled>No companies available</DropdownMenuCheckboxItem>
                      ) : (
                        suppliers.map((supplier) => (
                          <DropdownMenuCheckboxItem
                            key={supplier.id}
                            checked={selectedSuppliers.includes(supplier.company_name)}
                            onCheckedChange={() => toggleSupplier(supplier.company_name)}
                          >
                            {supplier.company_name}
                          </DropdownMenuCheckboxItem>
                        ))
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="export-payment-status" className="text-sm">Payment Status</Label>
                  <Select value={paymentStatus} onValueChange={(value) => setPaymentStatus(value as typeof paymentStatus)}>
                    <SelectTrigger id="export-payment-status" className="text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Purchase</SelectItem>
                      <SelectItem value="paid">Paid Purchase</SelectItem>
                      <SelectItem value="unpaid">Unpaid Purchase</SelectItem>
                      <SelectItem value="partially_paid">Partially Paid</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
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
                <Button onClick={handleExport} disabled={exportLoading} className="w-full">
                  {exportLoading ? 'Exporting...' : 'Export to Excel'}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
          <Button onClick={() => navigate('/purchase-orders/create')} className="w-full rounded-lg bg-amber-400 font-semibold text-slate-950 hover:bg-amber-300 xs:w-auto">
            <Plus className="mr-2 h-4 w-4" />
            <span className="hidden xs:inline">Create Purchase Order</span>
            <span className="xs:hidden">Create</span>
          </Button>
        </div>
      </div>

      <section aria-label="Purchase order overview" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <PurchaseMetricCard
          title="Purchase orders"
          value={pos.length.toLocaleString('en-IN')}
          detail={`${purchaseOverview.pendingCount} awaiting payment`}
          icon={<FileText className="h-5 w-5" />}
          color="teal"
        />
        <PurchaseMetricCard
          title="Total purchases"
          value={formatCurrency(purchaseOverview.totalAmount)}
          detail="Value of all purchase orders"
          icon={<CircleDollarSign className="h-5 w-5" />}
          color="blue"
        />
        <PurchaseMetricCard
          title="Payments made"
          value={formatCurrency(purchaseOverview.paidAmount)}
          detail={`${purchaseOverview.paidCount} orders fully paid`}
          icon={<WalletCards className="h-5 w-5" />}
          color="pink"
        />
        <PurchaseMetricCard
          title="Outstanding amount"
          value={formatCurrency(purchaseOverview.outstandingAmount)}
          detail="Payable to suppliers"
          icon={<Clock3 className="h-5 w-5" />}
          color="amber"
        />
      </section>

      <Card>
        <CardHeader className="px-4 py-4 sm:px-6">
          <CardTitle className="text-lg">Find a purchase order</CardTitle>
          <CardDescription>Search, filter by supplier, date range or payment status.</CardDescription>
        </CardHeader>
        <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            <div className="flex-1">
              <DocumentSearchInput
                id="search"
                label="Search orders"
                placeholder="Search PO, supplier, product, qty, or price..."
                value={searchQuery}
                suggestions={searchSuggestions}
                onChange={setSearchQuery}
              />
            </div>

            <div className="flex-1">
              <Label htmlFor="supplier-filter" className="mb-2 block text-xs sm:text-sm">Filter by supplier</Label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button id="supplier-filter" variant="outline" className="w-full justify-between text-sm font-normal">
                    <span className="truncate">
                      {selectedSuppliers.length === 0
                        ? 'All Suppliers'
                        : `${selectedSuppliers.length} supplier${selectedSuppliers.length === 1 ? '' : 's'} selected`}
                    </span>
                    <ChevronDown className="ml-2 h-4 w-4 shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-56">
                  {suppliers.length === 0 ? (
                    <DropdownMenuCheckboxItem disabled>No suppliers available</DropdownMenuCheckboxItem>
                  ) : (
                    suppliers.map((supplier) => (
                      <DropdownMenuCheckboxItem
                        key={supplier.id}
                        checked={selectedSuppliers.includes(supplier.company_name)}
                        onCheckedChange={() => toggleSupplier(supplier.company_name)}
                      >
                        {supplier.company_name}
                      </DropdownMenuCheckboxItem>
                    ))
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <div className="flex-1">
              <Label htmlFor="filter-from-date" className="mb-2 block text-xs sm:text-sm">From date</Label>
              <Input
                id="filter-from-date"
                type="date"
                value={filterFromDate}
                max={filterToDate || undefined}
                onChange={(e) => setFilterFromDate(e.target.value)}
                className="text-sm"
              />
            </div>

            <div className="flex-1">
              <Label htmlFor="filter-to-date" className="mb-2 block text-xs sm:text-sm">To date</Label>
              <Input
                id="filter-to-date"
                type="date"
                value={filterToDate}
                min={filterFromDate || undefined}
                onChange={(e) => setFilterToDate(e.target.value)}
                className="text-sm"
              />
            </div>

            <div className="flex-1">
              <Label htmlFor="payment-status-filter" className="mb-2 block text-xs sm:text-sm">Payment status</Label>
              <Select value={paymentStatus} onValueChange={(value) => setPaymentStatus(value as typeof paymentStatus)}>
                <SelectTrigger id="payment-status-filter" className="text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All orders</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="unpaid">Unpaid</SelectItem>
                  <SelectItem value="partially_paid">Partially paid</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {(searchQuery || selectedSuppliers.length > 0 || paymentStatus !== 'all' || filterFromDate || filterToDate) && (
              <div className="flex items-end lg:col-span-4">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleClearFilters}
                  className="h-9 w-full text-xs sm:h-10 sm:w-auto sm:text-sm"
                >
                  <X className="mr-2 h-4 w-4" />
                  Clear filters
                </Button>
              </div>
            )}
          </div>

          {(searchQuery || selectedSuppliers.length > 0 || paymentStatus !== 'all' || filterFromDate || filterToDate) && (
            <div className="mt-3 sm:mt-4">
              <p className="text-sm text-muted-foreground">
                Showing {filteredPOs.length} of {pos.length} purchase orders
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="border-b px-4 py-4 sm:px-6">
          <CardTitle className="text-lg">Purchase order register</CardTitle>
          <CardDescription>
            Showing {filteredPOs.length} {filteredPOs.length === 1 ? 'purchase order' : 'purchase orders'}
            {paymentStatus !== 'all' ? ` · ${paymentStatus.replace('_', ' ')}` : ''}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5">
          {filteredPOs.length === 0 ? (
            <div className="rounded-xl border border-dashed py-12 text-center">
              <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <FileText className="h-6 w-6 text-muted-foreground" />
              </span>
              <p className="mb-1 text-sm font-semibold">
                {pos.length === 0 ? 'No purchase orders created yet' : 'No purchase orders match your filters'}
              </p>
              <p className="mb-4 text-sm text-muted-foreground">
                {pos.length === 0 ? 'Create your first order to start tracking purchases.' : 'Try adjusting your search or filters.'}
              </p>
              {pos.length === 0 ? (
                <Button onClick={() => navigate('/purchase-orders/create')} className="rounded-lg bg-amber-400 font-semibold text-slate-950 hover:bg-amber-300">
                  <Plus className="h-4 w-4" /> Create your first purchase order
                </Button>
              ) : (
                <Button onClick={handleClearFilters} variant="outline">
                  Clear filters
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-sm">
                  <span className="text-muted-foreground">{filteredPOs.length} purchase orders</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(filteredPOs.reduce((sum, po) => sum + Number(po.grand_total || 0), 0))}
                  </span>
                </div>
                {filteredPOs.map((po) => (
                  <article key={po.id} className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <button
                          type="button"
                          className="break-words text-left font-semibold text-primary hover:underline"
                          onClick={() => navigate(`/purchase-orders/${po.id}`)}
                        >
                          {po.po_no}
                        </button>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {new Date(po.po_date).toLocaleDateString('en-IN')}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-semibold tabular-nums">{formatCurrency(Number(po.grand_total || 0))}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          GST {formatCurrency(Number(po.total_cgst || 0) + Number(po.total_sgst || 0) + Number(po.total_igst || 0))}
                        </p>
                      </div>
                    </div>
                    <div className="flex min-w-0 items-center gap-2.5 border-t pt-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-[11px] font-bold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                        {po.supplier_name.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0 break-words text-sm font-medium">{po.supplier_name}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 border-t pt-3 text-sm">
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">Invoice</p>
                        <p className="break-words">{po.invoice_no || '-'}</p>
                      </div>
                      {po.payment_status === 'partially_paid' && (
                        <div className="min-w-0 text-right">
                          <p className="text-xs text-muted-foreground">Paid / Due</p>
                          <p className="text-xs">
                            {formatCurrency(Number(po.amount_paid || 0))} / {formatCurrency(Math.max(0, Number(po.grand_total || 0) - Number(po.amount_paid || 0)))}
                          </p>
                        </div>
                      )}
                    </div>
                    <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
                      <div className="min-w-0 space-y-1">
                        <Label className="text-xs text-muted-foreground">Payment status</Label>
                        <Select
                          value={po.payment_status || 'unpaid'}
                          onValueChange={(value) => handlePaymentStatusChange(po.id, value as 'paid' | 'unpaid')}
                        >
                          <SelectTrigger className={`h-10 w-full text-xs ${
                            po.payment_status === 'paid'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : po.payment_status === 'partially_paid'
                                ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300'
                                : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                          }`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="paid">Paid</SelectItem>
                            <SelectItem value="unpaid">Unpaid</SelectItem>
                            <SelectItem value="partially_paid" disabled>Partially paid · record in Ledger</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <Label className="text-xs text-muted-foreground">Paid date</Label>
                        {po.payment_status === 'paid' ? (
                          <Input
                            type="date"
                            value={po.payment_confirmed_at?.slice(0, 10) || ''}
                            onChange={(event) => handlePaymentDateChange(po.id, event.target.value)}
                            className="h-10 text-xs"
                            aria-label={`Paid date for purchase order ${po.po_no}`}
                          />
                        ) : po.payment_status === 'partially_paid' && po.payment_confirmed_at ? (
                          <p className="flex h-10 items-center text-sm text-muted-foreground">
                            {new Date(`${po.payment_confirmed_at.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN')}
                          </p>
                        ) : (
                          <p className="flex h-10 items-center text-sm text-muted-foreground">Not paid</p>
                        )}
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => navigate(`/purchase-orders/${po.id}`)}
                      className="h-10 w-full rounded-lg"
                    >
                      View purchase order
                    </Button>
                  </article>
                ))}
              </div>

              <div className="hidden overflow-x-auto rounded-lg border md:block">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="whitespace-nowrap">PO number</TableHead>
                    <TableHead className="whitespace-nowrap">Invoice</TableHead>
                    <TableHead className="whitespace-nowrap">Date</TableHead>
                    <TableHead className="whitespace-nowrap">Supplier</TableHead>
                    <TableHead className="whitespace-nowrap text-right">Amount</TableHead>
                    <TableHead className="whitespace-nowrap text-right">GST</TableHead>
                    <TableHead className="whitespace-nowrap">Payment status</TableHead>
                    <TableHead className="whitespace-nowrap">Paid date</TableHead>
                    <TableHead className="whitespace-nowrap text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredPOs.map((po) => (
                    <TableRow key={po.id} className="transition-colors hover:bg-muted/30">
                      <TableCell className="whitespace-nowrap">
                        <button
                          type="button"
                          className="font-semibold text-primary hover:underline"
                          onClick={() => navigate(`/purchase-orders/${po.id}`)}
                        >
                          {po.po_no}
                        </button>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{po.invoice_no || '-'}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{new Date(po.po_date).toLocaleDateString('en-IN')}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-100 text-[11px] font-bold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                            {po.supplier_name.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="font-medium">{po.supplier_name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <span className="font-semibold">{formatCurrency(Number(po.grand_total || 0))}</span>
                        {po.payment_status === 'partially_paid' && (
                          <span className="mt-1 block text-[11px] font-normal text-muted-foreground">
                            {formatCurrency(Number(po.amount_paid || 0))} paid · {formatCurrency(Math.max(0, Number(po.grand_total || 0) - Number(po.amount_paid || 0)))} due
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right text-sm text-muted-foreground">
                        {formatCurrency(Number(po.total_cgst || 0) + Number(po.total_sgst || 0) + Number(po.total_igst || 0))}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={po.payment_status || 'unpaid'}
                          onValueChange={(value) => handlePaymentStatusChange(po.id, value as 'paid' | 'unpaid')}
                        >
                          <SelectTrigger className={`h-9 w-32 text-xs ${
                            po.payment_status === 'paid'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : po.payment_status === 'partially_paid'
                                ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300'
                                : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                          }`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="paid">
                              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-xs text-emerald-800">Paid</Badge>
                            </SelectItem>
                            <SelectItem value="unpaid">
                              <Badge variant="outline" className="border-rose-200 bg-rose-50 text-xs text-rose-800">Unpaid</Badge>
                            </SelectItem>
                            <SelectItem value="partially_paid" disabled>
                              <Badge variant="outline" className="border-sky-200 bg-sky-50 text-xs text-sky-800">Partially paid · record in Ledger</Badge>
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        {po.payment_status === 'paid' ? (
                          <Input
                            type="date"
                            value={po.payment_confirmed_at?.slice(0, 10) || ''}
                            onChange={(event) => handlePaymentDateChange(po.id, event.target.value)}
                            className="h-9 w-36 text-xs"
                            aria-label={`Paid date for purchase order ${po.po_no}`}
                          />
                        ) : po.payment_status === 'partially_paid' && po.payment_confirmed_at ? (
                          new Date(`${po.payment_confirmed_at.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN')
                        ) : '-'}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate(`/purchase-orders/${po.id}`)}
                          className="h-9 rounded-lg px-3 text-xs"
                        >
                          View
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="border-t-2 bg-muted/30 font-bold">
                    <TableCell colSpan={4}>TOTAL ({filteredPOs.length} orders)</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {formatCurrency(filteredPOs.reduce((sum, po) => sum + Number(po.grand_total || 0), 0))}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {formatCurrency(filteredPOs.reduce((sum, po) => sum + Number(po.total_cgst || 0) + Number(po.total_sgst || 0) + Number(po.total_igst || 0), 0))}
                    </TableCell>
                    <TableCell colSpan={3} />
                  </TableRow>
                </TableBody>
              </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
