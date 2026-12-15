import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, Check, CreditCard, Download, Eye, Landmark, Plus, Search, Wallet } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getAccountPaymentsForParty, getMyBills, getMyBillsWithItemsByCustomer, getMyCompany, getMyPurchaseOrders, getRecentAccountPayments, recordAccountPayment } from '@/db/api';
import type { AccountPayment, AccountPaymentDirection, AccountPaymentInput, Bill, BillWithItems, Company, PaymentStatus, PurchaseOrder } from '@/types';

const PAGE_SIZE = 1000;

type LedgerExportDatePreset = 'current_month' | 'previous_month' | 'financial_year' | 'custom';
type LedgerExportPaymentStatus = 'all' | 'paid' | 'pending';

function toLocalDateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getLedgerExportDateRange(
  preset: LedgerExportDatePreset,
  customStartDate: string,
  customEndDate: string,
  now = new Date(),
) {
  if (preset === 'custom') {
    return {
      startDate: customStartDate,
      endDate: customEndDate,
      label: 'Custom date range',
    };
  }

  if (preset === 'financial_year') {
    const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return {
      startDate: `${startYear}-04-01`,
      endDate: `${startYear + 1}-03-31`,
      label: `Financial year (${startYear}-${startYear + 1})`,
    };
  }

  const monthDate = preset === 'current_month'
    ? new Date(now.getFullYear(), now.getMonth(), 1)
    : new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const endDate = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0);

  return {
    startDate: toLocalDateInputValue(monthDate),
    endDate: toLocalDateInputValue(endDate),
    label: preset === 'current_month' ? 'Current month' : 'Previous month',
  };
}

const paymentStatusLabels: Record<'paid' | 'pending' | 'partially_paid', string> = {
  paid: 'Paid',
  pending: 'Pending',
  partially_paid: 'Partially paid',
};

const getLedgerPaymentStatus = (status: PaymentStatus): 'paid' | 'pending' | 'partially_paid' =>
  status === 'paid' ? 'paid' : status === 'partially_paid' ? 'partially_paid' : 'pending';

const getBillAmountPaid = (bill: Bill) =>
  Number(bill.amount_paid ?? (bill.payment_status === 'paid' ? bill.grand_total : 0));

const getPurchaseOrderAmountPaid = (order: PurchaseOrder) =>
  Number(order.amount_paid ?? (order.payment_status === 'paid' ? order.grand_total : 0));

async function loadCompanyLogoData(logoUrl: string): Promise<string> {
  const response = await fetch(logoUrl);
  if (!response.ok) throw new Error(`Logo request failed with status ${response.status}`);
  const logoBlob = await response.blob();
  const sourceDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Invalid logo data'));
    reader.onerror = () => reject(reader.error || new Error('Failed to read company logo'));
    reader.readAsDataURL(logoBlob);
  });
  const image = new Image();
  image.src = sourceDataUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to prepare company logo');
  context.drawImage(image, 0, 0);
  return canvas.toDataURL('image/png');
}

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);

const formatPdfCurrency = (amount: number) =>
  `INR ${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatDate = (date: string | null | undefined) =>
  date ? new Date(date).toLocaleDateString('en-IN') : '-';

function getLocalDateInputValue() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function loadAllBills() {
  const rows: Bill[] = [];
  let offset = 0;
  let page: Bill[];

  do {
    page = await getMyBills(PAGE_SIZE, offset);
    rows.push(...page);
    offset += page.length;
  } while (page.length === PAGE_SIZE);

  return rows;
}

async function loadAllPurchaseOrders() {
  const rows: PurchaseOrder[] = [];
  let offset = 0;
  let page: PurchaseOrder[];

  do {
    page = await getMyPurchaseOrders(PAGE_SIZE, offset);
    rows.push(...page);
    offset += page.length;
  } while (page.length === PAGE_SIZE);

  return rows;
}

export default function LedgerPage() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [accountPayments, setAccountPayments] = useState<AccountPayment[]>([]);
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportDatePreset, setExportDatePreset] = useState<LedgerExportDatePreset>('current_month');
  const [exportCustomFromDate, setExportCustomFromDate] = useState(() => getLedgerExportDateRange('current_month', '', '').startDate);
  const [exportCustomToDate, setExportCustomToDate] = useState(() => getLedgerExportDateRange('current_month', '', '').endDate);
  const [exportPaymentStatus, setExportPaymentStatus] = useState<LedgerExportPaymentStatus>('all');
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentDirection, setPaymentDirection] = useState<AccountPaymentDirection>('receipt');
  const [paymentParty, setPaymentParty] = useState('');
  const [selectedCompany, setSelectedCompany] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<'all' | 'paid' | 'pending'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const loadLedger = async () => {
      try {
        const [companyData, allBills, allPurchaseOrders, recentPayments] = await Promise.all([
          getMyCompany(),
          loadAllBills(),
          loadAllPurchaseOrders(),
          getRecentAccountPayments(),
        ]);

        setCompany(companyData);
        setBills(allBills);
        setPurchaseOrders(allPurchaseOrders);
        setAccountPayments(recentPayments);
      } catch (error) {
        console.error('Failed to load ledger:', error);
        toast.error('Failed to load ledger');
      } finally {
        setLoading(false);
      }
    };

    void loadLedger();
  }, []);

  const handleAccountPaymentSaved = async () => {
    const [allBills, allPurchaseOrders, recentPayments] = await Promise.all([
      loadAllBills(),
      loadAllPurchaseOrders(),
      getRecentAccountPayments(),
    ]);
    setBills(allBills);
    setPurchaseOrders(allPurchaseOrders);
    setAccountPayments(recentPayments);
  };

  const dateAndStatusFilteredBills = useMemo(() => {
    return bills.filter((bill) => {
      if (paymentStatus === 'paid' && bill.payment_status !== 'paid') return false;
      if (paymentStatus === 'pending' && bill.payment_status === 'paid') return false;
      if (fromDate && bill.bill_date < fromDate) return false;
      if (toDate && bill.bill_date > toDate) return false;
      return true;
    });
  }, [bills, paymentStatus, fromDate, toDate]);

  const filteredBills = useMemo(() => {
    const query = search.trim().toLowerCase();
    return dateAndStatusFilteredBills.filter((bill) => {
      if (selectedCompany && bill.customer_name !== selectedCompany) return false;
      if (
        query &&
        !bill.bill_no.toLowerCase().includes(query) &&
        !bill.customer_name.toLowerCase().includes(query)
      ) return false;
      return true;
    });
  }, [dateAndStatusFilteredBills, selectedCompany, search]);

  const companySummaries = useMemo(() => {
    const query = search.trim().toLowerCase();
    const summaries = new Map<string, {
      bills: Bill[];
      totalAmount: number;
      paidAmount: number;
      pendingAmount: number;
      gstAmount: number;
    }>();

    dateAndStatusFilteredBills.forEach((bill) => {
      if (query && !bill.customer_name.toLowerCase().includes(query)) return;
      const summary = summaries.get(bill.customer_name) || {
        bills: [],
        totalAmount: 0,
        paidAmount: 0,
        pendingAmount: 0,
        gstAmount: 0,
      };
      const amount = Number(bill.grand_total || 0);
      summary.bills.push(bill);
      summary.totalAmount += amount;
      summary.gstAmount += Number(bill.total_cgst || 0) + Number(bill.total_sgst || 0) + Number(bill.total_igst || 0);
      summary.paidAmount += getBillAmountPaid(bill);
      summary.pendingAmount += Math.max(0, amount - getBillAmountPaid(bill));
      summaries.set(bill.customer_name, summary);
    });

    return [...summaries.entries()].sort(([nameA], [nameB]) => nameA.localeCompare(nameB));
  }, [dateAndStatusFilteredBills, search]);

  const purchaseSummaries = useMemo(() => {
    const summaries = new Map<string, {
      orders: number;
      totalAmount: number;
      paidAmount: number;
      outstandingAmount: number;
    }>();

    purchaseOrders.forEach((order) => {
      const summary = summaries.get(order.supplier_name) || {
        orders: 0,
        totalAmount: 0,
        paidAmount: 0,
        outstandingAmount: 0,
      };
      const totalAmount = Number(order.grand_total || 0);
      const paidAmount = getPurchaseOrderAmountPaid(order);
      summary.orders += 1;
      summary.totalAmount += totalAmount;
      summary.paidAmount += paidAmount;
      summary.outstandingAmount += Math.max(0, totalAmount - paidAmount);
      summaries.set(order.supplier_name, summary);
    });

    return [...summaries.entries()].sort(([first], [second]) => first.localeCompare(second));
  }, [purchaseOrders]);
  const visibleAccountPayments = selectedCompany
    ? accountPayments.filter((payment) => payment.direction === 'receipt' && payment.party_name === selectedCompany)
    : accountPayments;

  const totals = useMemo(() => {
    const paidAmount = filteredBills.reduce((sum, bill) => sum + getBillAmountPaid(bill), 0);
    const outstandingAmount = filteredBills.reduce(
      (sum, bill) => sum + Math.max(0, Number(bill.grand_total || 0) - getBillAmountPaid(bill)),
      0,
    );
    const pendingAmount = outstandingAmount;

    return {
      billCount: filteredBills.length,
      totalAmount: paidAmount + outstandingAmount,
      paidAmount,
      outstandingAmount,
      pendingAmount,
      gstAmount: filteredBills.reduce(
        (sum, bill) => sum + Number(bill.total_cgst || 0) + Number(bill.total_sgst || 0) + Number(bill.total_igst || 0),
        0,
      ),
      pendingCount: filteredBills.filter((bill) => bill.payment_status !== 'paid').length,
    };
  }, [filteredBills]);

  const handleDownloadLedger = async () => {
    if (!selectedCompany) {
      toast.info('No ledger entries to export');
      return;
    }

    if (
      exportDatePreset === 'custom' &&
      (!exportCustomFromDate || !exportCustomToDate || exportCustomFromDate > exportCustomToDate)
    ) {
      toast.error('Choose a valid custom date range');
      return;
    }

    const exportDateRange = getLedgerExportDateRange(
      exportDatePreset,
      exportCustomFromDate,
      exportCustomToDate,
    );
    const statusBills = bills.filter((bill) => {
      if (bill.customer_name !== selectedCompany) return false;
      if (exportPaymentStatus === 'paid' && bill.payment_status !== 'paid') return false;
      if (exportPaymentStatus === 'pending' && bill.payment_status === 'paid') return false;
      return true;
    });
    const exportBills = statusBills.filter((bill) =>
      bill.bill_date >= exportDateRange.startDate && bill.bill_date <= exportDateRange.endDate
    );
    const exportBillIds = new Set(exportBills.map((bill) => bill.id));
    const statusBillIds = new Set(statusBills.map((bill) => bill.id));
    const exportTotals = exportBills.reduce(
      (summary, bill) => {
        const totalAmount = Number(bill.grand_total || 0);
        const amountPaid = getBillAmountPaid(bill);
        summary.totalAmount += totalAmount;
        summary.paidAmount += amountPaid;
        summary.pendingAmount += Math.max(0, totalAmount - amountPaid);
        summary.gstAmount += Number(bill.total_cgst || 0) + Number(bill.total_sgst || 0) + Number(bill.total_igst || 0);
        if (bill.payment_status !== 'paid') summary.pendingCount += 1;
        return summary;
      },
      { billCount: 0, totalAmount: 0, paidAmount: 0, pendingAmount: 0, gstAmount: 0, pendingCount: 0 },
    );
    exportTotals.billCount = exportBills.length;

    setDownloading(true);
    try {
      const companySlug = selectedCompany.replace(/[^\w-]+/g, '_');
      const companyBills = await getMyBillsWithItemsByCustomer(selectedCompany);
      const billDetails = new Map<string, BillWithItems>(
        companyBills
          .filter((bill) => exportBillIds.has(bill.id))
          .map((bill) => [bill.id, bill]),
      );
      const companyReceipts = await getAccountPaymentsForParty(selectedCompany, 'receipt');
      const allocatedByBillId = new Map<string, number>();
      companyReceipts.forEach((payment) => {
        payment.allocations.forEach((allocation) => {
          if (!allocation.bill_id) return;
          allocatedByBillId.set(
            allocation.bill_id,
            (allocatedByBillId.get(allocation.bill_id) || 0) + Number(allocation.allocated_amount),
          );
        });
      });
      const recordedReceiptRows = companyReceipts.flatMap((payment) => {
        if (payment.payment_date < exportDateRange.startDate || payment.payment_date > exportDateRange.endDate) return [];
        const includedAllocations = payment.allocations
          .filter((allocation) =>
            exportPaymentStatus === 'all' ||
            (allocation.bill_id !== null && statusBillIds.has(allocation.bill_id))
          )
          .map((allocation) => ({
            document_number: allocation.document_number,
            allocated_amount: Number(allocation.allocated_amount),
          }));
        if (includedAllocations.length === 0) return [];
        return [{
          id: payment.id,
          payment_date: payment.payment_date,
          payment_method: payment.payment_method,
          reference_number: payment.reference_number,
          includedAllocations,
          appliedAmount: includedAllocations.reduce((sum, allocation) => sum + allocation.allocated_amount, 0),
        }];
      });
      const legacyReceiptRows = statusBills.flatMap((bill) => {
        const paymentDate = bill.payment_confirmed_at?.slice(0, 10);
        const unrecordedAmount = Math.max(0, getBillAmountPaid(bill) - (allocatedByBillId.get(bill.id) || 0));
        if (
          !paymentDate ||
          paymentDate < exportDateRange.startDate ||
          paymentDate > exportDateRange.endDate ||
          unrecordedAmount <= 0.000001
        ) return [];
        return [{
          id: `invoice-payment-${bill.id}`,
          payment_date: paymentDate,
          payment_method: 'Invoice payment',
          reference_number: 'Recorded on invoice',
          includedAllocations: [{ document_number: bill.bill_no, allocated_amount: unrecordedAmount }],
          appliedAmount: unrecordedAmount,
        }];
      });
      const receiptRows = [...recordedReceiptRows, ...legacyReceiptRows]
        .sort((first, second) => first.payment_date.localeCompare(second.payment_date));
      const receivedTotal = receiptRows.reduce((sum, payment) => sum + payment.appliedAmount, 0);
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const columnWidths = [27, 48, 20, 22, 23, 23, 31, 38, 45];
      const headers = ['Bill No.', 'Job / Item Name', 'Qty', 'Bill Date', 'Delivery Date', 'Payment Date', 'GST Amount', 'Total Amount', 'Payment Status'];
      const tableWidth = columnWidths.reduce((sum, width) => sum + width, 0);
      const paymentColumnWidths = [28, 38, 42, 127, 42];
      const paymentHeaders = ['Date', 'Method', 'Reference', 'Invoices / allocation', 'Amount applied'];
      let y = margin;
      let logoData: string | null = null;
      let logoLoadFailed = false;
      if (company?.logo_url) {
        try {
          logoData = await loadCompanyLogoData(company.logo_url);
        } catch (error) {
          logoLoadFailed = true;
          console.error('Failed to load company logo for ledger PDF:', error);
        }
      }

      const drawTableHeader = () => {
        let x = margin;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7);
        headers.forEach((header, index) => {
          pdf.setFillColor(243, 244, 246);
          pdf.rect(x, y, columnWidths[index], 9, 'FD');
          const lines = pdf.splitTextToSize(header, columnWidths[index] - 3);
          pdf.text(lines, x + 1.5, y + 5.5);
          x += columnWidths[index];
        });
        y += 9;
      };

      const drawPaymentTableHeader = () => {
        let x = margin;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7);
        paymentHeaders.forEach((header, index) => {
          pdf.setFillColor(243, 244, 246);
          pdf.rect(x, y, paymentColumnWidths[index], 9, 'FD');
          const lines = pdf.splitTextToSize(header, paymentColumnWidths[index] - 3);
          pdf.text(lines, x + 1.5, y + 5.5);
          x += paymentColumnWidths[index];
        });
        y += 9;
      };

      const drawPageHeader = () => {
        const companyName = company?.company_name || 'BusinessPlus';
        const logoSize = logoData ? 18 : 0;
        const companyInfoX = margin + (logoData ? logoSize + 4 : 0);
        if (logoData) {
          pdf.addImage(logoData, 'PNG', margin, y, logoSize, logoSize);
        }
        pdf.setTextColor(17, 24, 39);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(15);
        pdf.text(companyName, companyInfoX, y + 6);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        let companyInfoY = y + 11;
        const companyLines = [
          ...(company?.address ? pdf.splitTextToSize(company.address, 140) : []),
          `Phone: ${company?.contact_phone || 'N/A'} | Email: ${company?.contact_email || 'N/A'}`,
          `GSTIN: ${company?.gst_number || 'N/A'}`,
        ];
        companyLines.forEach((line) => {
          pdf.text(line, companyInfoX, companyInfoY);
          companyInfoY += 4;
        });

        pdf.setTextColor(234, 88, 12);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(15);
        pdf.text('LEDGER STATEMENT', pageWidth - margin, y + 6, { align: 'right' });
        pdf.setTextColor(75, 85, 99);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        const filterLines = [
          `Customer: ${selectedCompany}`,
          `Period: ${formatDate(exportDateRange.startDate)} to ${formatDate(exportDateRange.endDate)} (${exportDateRange.label})`,
          `Payment Status: ${exportPaymentStatus === 'all' ? 'All statuses' : exportPaymentStatus === 'paid' ? 'Paid' : 'Pending / partially paid'}`,
          `Generated: ${formatDate(new Date().toISOString())}`,
        ];
        filterLines.forEach((line, index) => pdf.text(line, pageWidth - margin, y + 12 + index * 4, { align: 'right' }));

        y = Math.max(companyInfoY, y + 29) + 4;
        pdf.setDrawColor(209, 213, 219);
        pdf.line(margin, y, pageWidth - margin, y);
        y += 6;
      };

      const drawSectionHeading = (title: string) => {
        if (y + 14 > pageHeight - margin) {
          pdf.addPage();
          y = margin;
          drawPageHeader();
        }
        pdf.setFillColor(255, 247, 237);
        pdf.rect(margin, y, tableWidth, 8, 'F');
        pdf.setTextColor(154, 52, 18);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9);
        pdf.text(title, margin + 2, y + 5.5);
        y += 11;
      };

      const drawSummary = () => {
        const summary = [
          ['Bills', exportTotals.billCount.toLocaleString('en-IN')],
          ['GST Amount', formatPdfCurrency(exportTotals.gstAmount)],
          ['Total Billed', formatPdfCurrency(exportTotals.totalAmount)],
          ['Paid', formatPdfCurrency(exportTotals.paidAmount)],
          ['Pending', formatPdfCurrency(exportTotals.pendingAmount)],
          ['Receipts Applied', formatPdfCurrency(receivedTotal)],
        ];
        const gap = 3;
        const cardWidth = (tableWidth - gap * (summary.length - 1)) / summary.length;
        summary.forEach(([label, value], index) => {
          const x = margin + index * (cardWidth + gap);
          pdf.setDrawColor(209, 213, 219);
          pdf.rect(x, y, cardWidth, 14);
          pdf.setTextColor(107, 114, 128);
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(7);
          pdf.text(label, x + 2, y + 5);
          pdf.setTextColor(17, 24, 39);
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(8);
          pdf.text(value, x + 2, y + 10.5);
        });
        y += 19;
      };

      drawPageHeader();
      drawSummary();
      drawSectionHeading('INVOICES');
      drawTableHeader();

      const drawCell = (text: string, x: number, width: number, rowY: number, height: number, align: 'left' | 'right' = 'left') => {
        pdf.setDrawColor(209, 213, 219);
        pdf.rect(x, rowY, width, height);
        pdf.setTextColor(31, 41, 55);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        const lines = pdf.splitTextToSize(text || '-', width - 3);
        pdf.text(lines, align === 'right' ? x + width - 1.5 : x + 1.5, rowY + 4, { align });
      };

      if (exportBills.length === 0) {
        drawCell('No invoices found for the selected filters.', margin, tableWidth, y, 10);
        y += 10;
      }

      exportBills.forEach((bill) => {
        const detail = billDetails.get(bill.id);
        const items = detail?.bill_items.length ? detail.bill_items : [null];
        items.forEach((item, itemIndex) => {
          const jobLines = pdf.splitTextToSize(item?.item_name || '-', columnWidths[1] - 3);
          const qtyText = item ? `${Number(item.quantity)} ${item.unit || ''}`.trim() : '-';
          const qtyLines = pdf.splitTextToSize(qtyText, columnWidths[2] - 3);
          const rowHeight = Math.max(8, Math.max(jobLines.length, qtyLines.length) * 3.5 + 3);

          if (y + rowHeight > pageHeight - margin - 10) {
            pdf.addPage();
            y = margin;
            drawPageHeader();
            drawTableHeader();
          }

          let x = margin;
          const firstItem = itemIndex === 0;
          const gstAmount = Number(bill.total_cgst || 0) + Number(bill.total_sgst || 0) + Number(bill.total_igst || 0);
          const cells = [
            firstItem ? bill.bill_no : '',
            item?.item_name || '-',
            qtyText,
            firstItem ? formatDate(bill.bill_date) : '',
            firstItem ? formatDate(bill.delivery_challan_date) : '',
            firstItem && getBillAmountPaid(bill) > 0 ? formatDate(bill.payment_confirmed_at) : firstItem ? '-' : '',
            firstItem ? formatPdfCurrency(gstAmount) : '',
            firstItem ? formatPdfCurrency(Number(bill.grand_total || 0)) : '',
            firstItem ? paymentStatusLabels[getLedgerPaymentStatus(bill.payment_status)] : '',
          ];
          cells.forEach((text, index) => {
            drawCell(text, x, columnWidths[index], y, rowHeight, index === 6 || index === 7 ? 'right' : 'left');
            x += columnWidths[index];
          });
          y += rowHeight;
        });
      });

      if (y + 14 > pageHeight - margin) {
        pdf.addPage();
        y = margin;
        drawPageHeader();
      }
      y += 5;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(17, 24, 39);
      pdf.text(
        `Invoice total: ${formatPdfCurrency(exportTotals.totalAmount)}   |   GST: ${formatPdfCurrency(exportTotals.gstAmount)}   |   Pending: ${formatPdfCurrency(exportTotals.pendingAmount)}`,
        pageWidth - margin,
        y,
        { align: 'right', maxWidth: tableWidth },
      );
      y += 9;

      drawSectionHeading('PAYMENTS RECEIVED');
      drawPaymentTableHeader();

      const paymentRows = receiptRows.map((payment) => {
        const allocationText = payment.includedAllocations
          .map((allocation) => `${allocation.document_number} (${formatPdfCurrency(Number(allocation.allocated_amount))})`)
          .join(', ');
        return [
          formatDate(payment.payment_date),
          payment.payment_method || '-',
          payment.reference_number || '-',
          allocationText || '-',
          formatPdfCurrency(payment.appliedAmount),
        ];
      });

      if (paymentRows.length === 0) {
        if (y + 10 > pageHeight - margin - 8) {
          pdf.addPage();
          y = margin;
          drawPageHeader();
          drawPaymentTableHeader();
        }
        drawCell(
          'No receipts recorded in the selected payment period. Check the invoice section for payment dates.',
          margin,
          tableWidth,
          y,
          10,
        );
        y += 10;
      } else {
        paymentRows.forEach((cells) => {
          const linesPerCell = cells.map((text, index) =>
            pdf.splitTextToSize(text || '-', paymentColumnWidths[index] - 3).length,
          );
          const rowHeight = Math.max(8, Math.max(...linesPerCell) * 3.5 + 3);

          if (y + rowHeight > pageHeight - margin - 8) {
            pdf.addPage();
            y = margin;
            drawPageHeader();
            drawPaymentTableHeader();
          }

          let x = margin;
          cells.forEach((text, index) => {
            drawCell(text, x, paymentColumnWidths[index], y, rowHeight, index === 4 ? 'right' : 'left');
            x += paymentColumnWidths[index];
          });
          y += rowHeight;
        });
      }

      if (y + 14 > pageHeight - margin) {
        pdf.addPage();
        y = margin;
        drawPageHeader();
      }
      y += 5;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(17, 24, 39);
      pdf.text(`Total applied: ${formatPdfCurrency(receivedTotal)}`, pageWidth - margin, y, { align: 'right' });

      for (let page = 1; page <= pdf.getNumberOfPages(); page += 1) {
        pdf.setPage(page);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(107, 114, 128);
        pdf.text(`Page ${page} of ${pdf.getNumberOfPages()}`, pageWidth - margin, pageHeight - 5, { align: 'right' });
      }

      pdf.save(`Ledger_${companySlug}_${new Date().toISOString().slice(0, 10)}.pdf`);
      setExportDialogOpen(false);
      if (logoLoadFailed) {
        toast.error('Ledger PDF downloaded, but the company logo could not be loaded');
      } else {
        toast.success(`Ledger for ${selectedCompany} downloaded as PDF`);
      }
    } catch (error) {
      console.error('Failed to download ledger PDF:', error);
      toast.error('Failed to download ledger PDF');
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-48 bg-muted" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((item) => <Skeleton key={item} className="h-28 bg-muted" />)}
        </div>
        <Skeleton className="h-72 bg-muted" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold"><BookOpen className="h-7 w-7" /> Ledger</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {selectedCompany ? `Ledger for ${selectedCompany}` : 'Company-wise billing, payment and GST summary'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {selectedCompany && (
            <>
              <Button variant="outline" onClick={() => setSelectedCompany(null)}>
                <ArrowLeft className="mr-2 h-4 w-4" /> Back to companies
              </Button>
              <Button onClick={() => setExportDialogOpen(true)} disabled={downloading}>
                <Download className="mr-2 h-4 w-4" />
                Download Ledger PDF
              </Button>
            </>
          )}
          <Button onClick={() => {
            setPaymentDirection('receipt');
            setPaymentParty(selectedCompany || '');
            setPaymentDialogOpen(true);
          }} className="rounded-lg bg-amber-400 font-semibold text-slate-950 hover:bg-amber-300">
            <Plus className="mr-2 h-4 w-4" /> {selectedCompany ? 'Received payment' : 'Record payment'}
          </Button>
        </div>
      </div>

      <Card className="print:hidden">
        <CardHeader><CardTitle>Filter Ledger</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-2">
            <Label htmlFor="ledger-status">Payment Status</Label>
            <Select value={paymentStatus} onValueChange={(value) => setPaymentStatus(value as typeof paymentStatus)}>
              <SelectTrigger id="ledger-status"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="paid">Paid</SelectItem>
                <SelectItem value="pending">Outstanding</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ledger-from">From Date</Label>
            <Input id="ledger-from" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ledger-to">To Date</Label>
            <Input id="ledger-to" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ledger-search">{selectedCompany ? 'Search invoice' : 'Search company'}</Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="ledger-search"
                className="pl-9"
                placeholder={selectedCompany ? 'Invoice number' : 'Company name'}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {selectedCompany ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5 print:hidden">
          <SummaryCard title="Total Bills" value={totals.billCount.toLocaleString('en-IN')} detail={`${totals.pendingCount} pending`} />
          <SummaryCard title="GST Amount" value={formatCurrency(totals.gstAmount)} />
          <SummaryCard title="Total Billed" value={formatCurrency(totals.totalAmount)} />
          <SummaryCard title="Paid Amount" value={formatCurrency(totals.paidAmount)} />
          <SummaryCard title="Pending Amount" value={formatCurrency(totals.pendingAmount)} />
        </div>
      ) : (
        <Card className="print:hidden">
          <CardHeader><CardTitle>Company Ledger Summary</CardTitle></CardHeader>
          <CardContent>
            {companySummaries.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">No companies found for the selected filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Company</TableHead>
                      <TableHead className="text-right">Bills</TableHead>
                      <TableHead className="text-right">GST Amount</TableHead>
                      <TableHead className="text-right">Total Billing</TableHead>
                      <TableHead className="text-right">Paid</TableHead>
                      <TableHead className="text-right">Pending</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {companySummaries.map(([customerName, summary]) => (
                      <TableRow key={customerName}>
                        <TableCell className="font-medium">{customerName}</TableCell>
                        <TableCell className="text-right">{summary.bills.length}</TableCell>
                        <TableCell className="text-right">
                          {formatCurrency(summary.gstAmount)}
                        </TableCell>
                        <TableCell className="text-right">{formatCurrency(summary.totalAmount)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(summary.paidAmount)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(summary.pendingAmount)}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={summary.pendingAmount <= 0}
                                onClick={() => {
                                  setPaymentDirection('receipt');
                                  setPaymentParty(customerName);
                                  setPaymentDialogOpen(true);
                                }}
                              >
                                <Wallet className="mr-1 h-4 w-4" /> Received payment
                              </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setSelectedCompany(customerName);
                                setSearch('');
                              }}
                            >
                              <Eye className="mr-1 h-4 w-4" /> View
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {!selectedCompany && <Card className="print:hidden">
        <CardHeader>
          <CardTitle>Supplier purchase balances</CardTitle>
          <p className="text-sm text-muted-foreground">Track purchase orders, payments made and remaining supplier balances.</p>
        </CardHeader>
        <CardContent>
          {purchaseSummaries.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No supplier purchase orders found.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Supplier</TableHead>
                    <TableHead className="text-right">Orders</TableHead>
                    <TableHead className="text-right">Total purchases</TableHead>
                    <TableHead className="text-right">Paid</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {purchaseSummaries.map(([supplierName, summary]) => (
                    <TableRow key={supplierName}>
                      <TableCell className="font-medium">{supplierName}</TableCell>
                      <TableCell className="text-right">{summary.orders}</TableCell>
                      <TableCell className="text-right">{formatCurrency(summary.totalAmount)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(summary.paidAmount)}</TableCell>
                      <TableCell className="text-right font-semibold">{formatCurrency(summary.outstandingAmount)}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={summary.outstandingAmount <= 0}
                          onClick={() => {
                            setPaymentDirection('payment');
                            setPaymentParty(supplierName);
                            setPaymentDialogOpen(true);
                          }}
                        >
                          <CreditCard className="mr-1.5 h-4 w-4" /> Make payment
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>}

      <Card className="print:hidden">
        <CardHeader>
          <CardTitle>{selectedCompany ? 'Recent customer receipts' : 'Recent account payments'}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {selectedCompany
              ? `Receipts recorded for ${selectedCompany}.`
              : 'Customer receipts and supplier payments recorded against invoices.'}
          </p>
        </CardHeader>
        <CardContent>
          {visibleAccountPayments.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {selectedCompany ? 'No receipts recorded for this customer yet.' : 'No account payments recorded yet.'}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Applied to</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Method / reference</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleAccountPayments.map((payment) => (
                    <TableRow key={payment.id}>
                      <TableCell className="whitespace-nowrap">{formatDate(payment.payment_date)}</TableCell>
                      <TableCell>
                        <Badge variant={payment.direction === 'receipt' ? 'default' : 'secondary'}>
                          {payment.direction === 'receipt' ? 'Received' : 'Paid'}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-medium">{payment.party_name}</TableCell>
                      <TableCell className="min-w-[180px]">
                        <div className="flex flex-wrap gap-1">
                          {payment.allocations.map((allocation) => (
                            <span key={allocation.id} className="rounded-md bg-muted px-2 py-1 text-xs">
                              {allocation.document_number}
                            </span>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-semibold">{formatCurrency(Number(payment.amount))}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {[payment.payment_method, payment.reference_number].filter(Boolean).join(' · ') || '-'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedCompany && (
        <Card className="print:hidden">
        <CardHeader><CardTitle>{selectedCompany} - Bills</CardTitle></CardHeader>
        <CardContent>
          {filteredBills.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">No bills found for the selected filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bill No.</TableHead>
                    <TableHead>Bill Date</TableHead>
                    <TableHead>Delivery Date</TableHead>
                    <TableHead>Payment Date</TableHead>
                    <TableHead>GST Amount</TableHead>
                    <TableHead>Total Amount</TableHead>
                    <TableHead>Balance</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">View Bill</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredBills.map((bill) => (
                    <TableRow key={bill.id}>
                      <TableCell className="font-medium">{bill.bill_no}</TableCell>
                      <TableCell>{formatDate(bill.bill_date)}</TableCell>
                      <TableCell>{formatDate(bill.delivery_challan_date)}</TableCell>
                      <TableCell>{getBillAmountPaid(bill) > 0 ? formatDate(bill.payment_confirmed_at) : '-'}</TableCell>
                      <TableCell>{formatCurrency(Number(bill.total_cgst || 0) + Number(bill.total_sgst || 0) + Number(bill.total_igst || 0))}</TableCell>
                      <TableCell>{formatCurrency(Number(bill.grand_total || 0))}</TableCell>
                      <TableCell>{formatCurrency(Math.max(0, Number(bill.grand_total || 0) - getBillAmountPaid(bill)))}</TableCell>
                      <TableCell>
                        <Badge variant={bill.payment_status === 'paid' ? 'default' : 'secondary'}>
                          {paymentStatusLabels[getLedgerPaymentStatus(bill.payment_status)]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => navigate(`/bills/${bill.id}`)} aria-label={`View bill ${bill.bill_no}`}>
                          <Eye className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
        </Card>
      )}

      <Dialog open={exportDialogOpen} onOpenChange={setExportDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Download Ledger PDF</DialogTitle>
            <DialogDescription>
              Invoice dates and payment dates use the selected period. Pending includes unpaid and partially paid invoices.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ledger-export-period">Date period</Label>
              <Select value={exportDatePreset} onValueChange={(value) => setExportDatePreset(value as LedgerExportDatePreset)}>
                <SelectTrigger id="ledger-export-period"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="current_month">Current month</SelectItem>
                  <SelectItem value="previous_month">Previous month</SelectItem>
                  <SelectItem value="financial_year">Financial year (April–March)</SelectItem>
                  <SelectItem value="custom">Custom date range</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {exportDatePreset === 'custom' && (
              <div className="col-span-full grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="ledger-export-from">From date</Label>
                  <Input
                    id="ledger-export-from"
                    type="date"
                    value={exportCustomFromDate}
                    max={exportCustomToDate || undefined}
                    onChange={(event) => setExportCustomFromDate(event.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ledger-export-to">To date</Label>
                  <Input
                    id="ledger-export-to"
                    type="date"
                    value={exportCustomToDate}
                    min={exportCustomFromDate || undefined}
                    onChange={(event) => setExportCustomToDate(event.target.value)}
                  />
                </div>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="ledger-export-status">Payment status</Label>
              <Select value={exportPaymentStatus} onValueChange={(value) => setExportPaymentStatus(value as LedgerExportPaymentStatus)}>
                <SelectTrigger id="ledger-export-status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All invoices</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="pending">Pending (including partially paid)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setExportDialogOpen(false)} disabled={downloading}>Cancel</Button>
            <Button type="button" onClick={() => void handleDownloadLedger()} disabled={downloading} className="bg-teal-800 text-white hover:bg-teal-700">
              <Download className="mr-2 h-4 w-4" />
              {downloading ? 'Preparing PDF...' : 'Download PDF'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RecordAccountPaymentDialog
        open={paymentDialogOpen}
        onOpenChange={setPaymentDialogOpen}
        initialDirection={paymentDirection}
        initialParty={paymentParty}
        bills={bills}
        purchaseOrders={purchaseOrders}
        onSaved={handleAccountPaymentSaved}
      />
    </div>
  );
}

function SummaryCard({ title, value, detail }: { title: string; value: string; detail?: string }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle></CardHeader>
      <CardContent>
        <p className="text-xl font-bold">{value}</p>
        {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
      </CardContent>
    </Card>
  );
}

interface PaymentDocument {
  id: string;
  documentNumber: string;
  date: string;
  partyName: string;
  totalAmount: number;
  amountPaid: number;
}

function RecordAccountPaymentDialog({
  open,
  onOpenChange,
  initialDirection,
  initialParty,
  bills,
  purchaseOrders,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialDirection: AccountPaymentDirection;
  initialParty: string;
  bills: Bill[];
  purchaseOrders: PurchaseOrder[];
  onSaved: () => Promise<void>;
}) {
  const direction = initialDirection;
  const [partyName, setPartyName] = useState('');
  const [paymentDate, setPaymentDate] = useState(getLocalDateInputValue());
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [selectedDocuments, setSelectedDocuments] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPartyName(initialParty);
    setPaymentDate(getLocalDateInputValue());
    setPaymentAmount('');
    setPaymentMethod('');
    setReferenceNumber('');
    setSelectedDocuments({});
  }, [initialDirection, initialParty, open]);

  const documents = useMemo<PaymentDocument[]>(() => {
    if (direction === 'receipt') {
      return bills.map((bill) => ({
        id: bill.id,
        documentNumber: bill.bill_no,
        date: bill.bill_date,
        partyName: bill.customer_name,
        totalAmount: Number(bill.grand_total || 0),
        amountPaid: getBillAmountPaid(bill),
      }));
    }

    return purchaseOrders.map((order) => ({
      id: order.id,
      documentNumber: order.invoice_no || order.po_no,
      date: order.po_date,
      partyName: order.supplier_name,
      totalAmount: Number(order.grand_total || 0),
      amountPaid: getPurchaseOrderAmountPaid(order),
    }));
  }, [bills, direction, purchaseOrders]);

  const parties = useMemo(
    () => [...new Set(documents.filter((document) => document.totalAmount > document.amountPaid).map((document) => document.partyName))]
      .sort((first, second) => first.localeCompare(second)),
    [documents],
  );
  const partyDocuments = documents
    .filter((document) => document.partyName === partyName && document.totalAmount > document.amountPaid)
    .map((document) => ({
      ...document,
      outstanding: Math.max(0, document.totalAmount - document.amountPaid),
    }))
    .sort((first, second) => first.date.localeCompare(second.date) || first.documentNumber.localeCompare(second.documentNumber));
  const checkedDocuments = partyDocuments.filter((document) => selectedDocuments[document.id]);
  const requestedAmount = Number(paymentAmount) || 0;
  const requestedCents = Math.max(0, Math.round(requestedAmount * 100));
  const selectedOutstandingCents = checkedDocuments.reduce((sum, document) => sum + Math.round(document.outstanding * 100), 0);
  let amountRemainingCents = requestedCents;
  const allocationPreview = checkedDocuments.map((document) => {
    const allocationCents = Math.min(Math.round(document.outstanding * 100), amountRemainingCents);
    amountRemainingCents = Math.max(0, amountRemainingCents - allocationCents);
    return { ...document, allocationAmount: allocationCents / 100 };
  });
  const allocatedTotalCents = allocationPreview.reduce((sum, document) => sum + Math.round(document.allocationAmount * 100), 0);
  const allocatedTotal = allocatedTotalCents / 100;
  const unappliedAmount = Math.max(0, requestedCents - selectedOutstandingCents) / 100;

  const handleSave = async () => {
    if (!partyName) {
      toast.error('Select a customer or supplier');
      return;
    }
    if (!paymentDate) {
      toast.error('Select the payment date');
      return;
    }

    const allocations = allocationPreview
      .map((document) => ({
        document_id: document.id,
        amount: document.allocationAmount,
      }))
      .filter((allocation) => allocation.amount > 0);

    if (allocations.length === 0 || requestedAmount <= 0) {
      toast.error('Enter an amount and select at least one invoice');
      return;
    }
    if (unappliedAmount > 0.000001) {
      toast.error('The payment amount exceeds the outstanding balance of the selected invoices');
      return;
    }
    if (Math.abs(requestedAmount * 100 - Math.round(requestedAmount * 100)) > 0.000001) {
      toast.error('Payment amount can have at most two decimal places');
      return;
    }

    const input: AccountPaymentInput = {
      direction,
      party_name: partyName,
      payment_date: paymentDate,
      allocations: allocations.map(({ document_id, amount }) => ({ document_id, amount })),
      payment_method: paymentMethod || undefined,
      reference_number: referenceNumber.trim() || undefined,
    };

    setSaving(true);
    try {
      await recordAccountPayment(input);
      onOpenChange(false);
      toast.success(direction === 'receipt' ? 'Customer payment recorded' : 'Supplier payment recorded');
      try {
        await onSaved();
      } catch (refreshError) {
        console.error('Payment saved but ledger refresh failed:', refreshError);
        toast.error('Payment was saved, but the ledger could not refresh. Reopen the page to see the latest balances.');
      }
    } catch (error) {
      console.error('Failed to record account payment:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to record payment');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[95vw] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{direction === 'receipt' ? 'Received payment' : 'Supplier payment'}</DialogTitle>
          <DialogDescription>
            {direction === 'receipt'
              ? 'Enter the amount received from the customer, then select the invoices it should cover.'
              : 'Enter the amount paid to the supplier, then select the purchase orders it should cover.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="account-payment-party">{direction === 'receipt' ? 'Customer' : 'Supplier'}</Label>
              <Select value={partyName} onValueChange={(value) => {
                setPartyName(value);
                setPaymentAmount('');
                setSelectedDocuments({});
              }}>
                <SelectTrigger id="account-payment-party">
                  <SelectValue placeholder={`Select ${direction === 'receipt' ? 'customer' : 'supplier'}`} />
                </SelectTrigger>
                <SelectContent>
                  {parties.map((party) => <SelectItem key={party} value={party}>{party}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-payment-date">Payment date</Label>
              <Input id="account-payment-date" type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-payment-amount">{direction === 'receipt' ? 'Amount received' : 'Amount paid'}</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
                <Input
                  id="account-payment-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={paymentAmount}
                  onChange={(event) => setPaymentAmount(event.target.value)}
                  placeholder="0.00"
                  className="pl-8"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-payment-method">Payment method</Label>
              <Select value={paymentMethod || 'unspecified'} onValueChange={(value) => setPaymentMethod(value === 'unspecified' ? '' : value)}>
                <SelectTrigger id="account-payment-method"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unspecified">Select method (optional)</SelectItem>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="upi">UPI</SelectItem>
                  <SelectItem value="bank_transfer">Bank transfer</SelectItem>
                  <SelectItem value="cheque">Cheque</SelectItem>
                  <SelectItem value="card">Card</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-payment-reference">Reference number</Label>
              <Input id="account-payment-reference" value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} placeholder="UTR, cheque no. (optional)" />
            </div>
          </div>

          {partyName && (
            <section className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Outstanding {direction === 'receipt' ? 'bills' : 'purchase orders'}</h3>
                  <p className="text-xs text-muted-foreground">
                    Tick the invoices to include. Amount applies oldest selected invoice first.
                  </p>
                </div>
                {partyDocuments.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSelectedDocuments(Object.fromEntries(partyDocuments.map((document) => [document.id, true])));
                      setPaymentAmount(partyDocuments.reduce((sum, document) => sum + document.outstanding, 0).toFixed(2));
                    }}
                  >
                    Select all &amp; fill total
                  </Button>
                )}
              </div>

              {partyDocuments.length === 0 ? (
                <p className="rounded-lg bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">
                  No outstanding documents for this company.
                </p>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border p-2">
                  {partyDocuments.map((document) => (
                    <label key={document.id} htmlFor={`payment-document-${document.id}`} className="grid cursor-pointer gap-3 rounded-lg bg-muted/30 p-3 transition-colors hover:bg-muted/60 sm:grid-cols-[20px_minmax(0,1fr)_150px] sm:items-center">
                      <Checkbox
                        id={`payment-document-${document.id}`}
                        checked={Boolean(selectedDocuments[document.id])}
                        onCheckedChange={(checked) => setSelectedDocuments((current) => ({
                          ...current,
                          [document.id]: checked === true,
                        }))}
                        aria-label={`Include ${document.documentNumber} in this payment`}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">{document.documentNumber}</span>
                          <span className="text-xs text-muted-foreground">{formatDate(document.date)}</span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Total {formatCurrency(document.totalAmount)} · Paid {formatCurrency(document.amountPaid)} ·
                          <span className="font-semibold text-foreground"> Due {formatCurrency(document.outstanding)}</span>
                        </p>
                      </div>
                      <span className="text-left text-sm font-semibold sm:text-right">
                        {selectedDocuments[document.id]
                          ? formatCurrency(allocationPreview.find((allocation) => allocation.id === document.id)?.allocationAmount || 0)
                          : 'Not selected'}
                      </span>
                    </label>
                  ))}
                </div>
              )}
              <div className="space-y-2 rounded-lg bg-teal-50 px-4 py-3 dark:bg-teal-950/40">
                <div className="flex items-center justify-between text-sm">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <Landmark className="h-4 w-4" /> Payment entered
                  </span>
                  <span className="font-semibold">{formatCurrency(requestedAmount)}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Allocated to selected invoices</span>
                  <span className="font-semibold">{formatCurrency(allocatedTotal)}</span>
                </div>
                {unappliedAmount > 0.000001 && (
                  <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                    {formatCurrency(unappliedAmount)} is not covered by the selected invoices. Select more invoices or reduce the amount.
                  </p>
                )}
              </div>
            </section>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={() => void handleSave()} disabled={saving || !partyName || checkedDocuments.length === 0 || requestedAmount <= 0 || unappliedAmount > 0.000001} className="bg-teal-800 text-white hover:bg-teal-700">
            <Check className="mr-2 h-4 w-4" /> {saving ? 'Saving payment...' : direction === 'receipt' ? 'Save received payment' : 'Save supplier payment'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
