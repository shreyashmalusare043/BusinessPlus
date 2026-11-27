import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, Download, Eye, Search } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getMyBills, getMyBillsWithItemsByCustomer, getMyCompany } from '@/db/api';
import type { Bill, BillWithItems, Company, PaymentStatus } from '@/types';

const PAGE_SIZE = 1000;

const paymentStatusLabels: Record<'paid' | 'pending', string> = {
  paid: 'Paid',
  pending: 'Pending',
};

const getLedgerPaymentStatus = (status: PaymentStatus): 'paid' | 'pending' =>
  status === 'paid' ? 'paid' : 'pending';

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

export default function LedgerPage() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [selectedCompany, setSelectedCompany] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<'all' | 'paid' | 'pending'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const loadLedger = async () => {
      try {
        const [companyData, firstPage] = await Promise.all([
          getMyCompany(),
          getMyBills(PAGE_SIZE, 0),
        ]);
        const allBills = [...firstPage];
        let offset = firstPage.length;

        while (firstPage.length === PAGE_SIZE && offset > 0) {
          const nextPage = await getMyBills(PAGE_SIZE, offset);
          allBills.push(...nextPage);
          offset += nextPage.length;
          if (nextPage.length < PAGE_SIZE) break;
        }

        setCompany(companyData);
        setBills(allBills);
      } catch (error) {
        console.error('Failed to load ledger:', error);
        toast.error('Failed to load ledger');
      } finally {
        setLoading(false);
      }
    };

    void loadLedger();
  }, []);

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
      if (bill.payment_status === 'paid') summary.paidAmount += amount;
      else summary.pendingAmount += amount;
      summaries.set(bill.customer_name, summary);
    });

    return [...summaries.entries()].sort(([nameA], [nameB]) => nameA.localeCompare(nameB));
  }, [dateAndStatusFilteredBills, search]);

  const totals = useMemo(() => {
    const paidAmount = filteredBills
      .filter((bill) => bill.payment_status === 'paid')
      .reduce((sum, bill) => sum + Number(bill.grand_total || 0), 0);
    const outstandingAmount = filteredBills
      .filter((bill) => bill.payment_status !== 'paid')
      .reduce((sum, bill) => sum + Number(bill.grand_total || 0), 0);
    const pendingAmount = filteredBills
      .filter((bill) => bill.payment_status !== 'paid')
      .reduce((sum, bill) => sum + Number(bill.grand_total || 0), 0);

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
    if (!selectedCompany || filteredBills.length === 0) {
      toast.info('No ledger entries to export');
      return;
    }

    setDownloading(true);
    try {
      const companySlug = selectedCompany.replace(/[^\w-]+/g, '_');
      const companyBills = await getMyBillsWithItemsByCustomer(selectedCompany);
      const billDetails = new Map<string, BillWithItems>(
        companyBills
          .filter((bill) => filteredBills.some((filteredBill) => filteredBill.id === bill.id))
          .map((bill) => [bill.id, bill]),
      );
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const columnWidths = [27, 48, 20, 22, 23, 23, 31, 38, 45];
      const headers = ['Bill No.', 'Job / Item Name', 'Qty', 'Bill Date', 'Delivery Date', 'Payment Date', 'GST Amount', 'Total Amount', 'Payment Status'];
      const tableWidth = columnWidths.reduce((sum, width) => sum + width, 0);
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
          `Period: ${fromDate ? formatDate(fromDate) : 'All dates'}${toDate ? ` to ${formatDate(toDate)}` : ''}`,
          `Payment Status: ${paymentStatus === 'all' ? 'All statuses' : paymentStatusLabels[paymentStatus]}`,
          `Generated: ${formatDate(new Date().toISOString())}`,
        ];
        filterLines.forEach((line, index) => pdf.text(line, pageWidth - margin, y + 12 + index * 4, { align: 'right' }));

        y = Math.max(companyInfoY, y + 29) + 4;
        pdf.setDrawColor(209, 213, 219);
        pdf.line(margin, y, pageWidth - margin, y);
        y += 6;
      };

      const drawSummary = () => {
        const summary = [
          ['Bills', totals.billCount.toLocaleString('en-IN')],
          ['GST Amount', formatPdfCurrency(totals.gstAmount)],
          ['Total Billed', formatPdfCurrency(totals.totalAmount)],
          ['Paid', formatPdfCurrency(totals.paidAmount)],
          ['Pending', formatPdfCurrency(totals.pendingAmount)],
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

      filteredBills.forEach((bill) => {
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
            firstItem && bill.payment_status === 'paid' ? formatDate(bill.payment_confirmed_at) : firstItem ? '-' : '',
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
        `Total: ${formatPdfCurrency(totals.totalAmount)}   |   GST: ${formatPdfCurrency(totals.gstAmount)}   |   Pending: ${formatPdfCurrency(totals.outstandingAmount)}`,
        pageWidth - margin,
        y,
        { align: 'right', maxWidth: tableWidth },
      );

      for (let page = 1; page <= pdf.getNumberOfPages(); page += 1) {
        pdf.setPage(page);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(107, 114, 128);
        pdf.text(`Page ${page} of ${pdf.getNumberOfPages()}`, pageWidth - margin, pageHeight - 5, { align: 'right' });
      }

      pdf.save(`Ledger_${companySlug}_${new Date().toISOString().slice(0, 10)}.pdf`);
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
        {selectedCompany && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setSelectedCompany(null)}>
              <ArrowLeft className="mr-2 h-4 w-4" /> Companies
            </Button>
            <Button onClick={handleDownloadLedger} disabled={downloading || filteredBills.length === 0}>
              <Download className="mr-2 h-4 w-4" />
              {downloading ? 'Preparing PDF...' : 'Download Ledger PDF'}
            </Button>
          </div>
        )}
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
                <SelectItem value="pending">Pending</SelectItem>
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
                      <TableCell>{bill.payment_status === 'paid' ? formatDate(bill.payment_confirmed_at) : '-'}</TableCell>
                      <TableCell>{formatCurrency(Number(bill.total_cgst || 0) + Number(bill.total_sgst || 0) + Number(bill.total_igst || 0))}</TableCell>
                      <TableCell>{formatCurrency(Number(bill.grand_total || 0))}</TableCell>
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
