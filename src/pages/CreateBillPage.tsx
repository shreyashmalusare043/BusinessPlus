import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useForm, useFieldArray } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { createBill, createOutwardForBill, getAvailableInwardItems, updateBill, getMyCustomers, createCustomer, checkSubscriptionStatus, getBillById, getMyCompany, getMyChallansWithItemsByParty, getDocumentNumberSettings, getNextBillNo, updateDocumentNumberSettings } from '@/db/api';
import { supabase } from '@/db/supabase';
import { ChevronDown, Loader2, Plus, Trash2, UserPlus, Crown } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { deleteBillDraft, getBillDraft, saveBillDraft } from '@/lib/billDrafts';
import type { Bill, BillForm, BillItemForm, Customer, BillWithItems, AvailableInwardItem, DeliveryChallanWithItems } from '@/types';
import { createBillPdfBase64 } from '@/lib/paymentEmail';
import GstVerificationControls from '@/components/common/GstVerificationControls';
import type { GstVerificationResult } from '@/lib/gstVerification';
import { getNextDocumentNumber, type DocumentNumberMode } from '@/lib/documentNumbers';

const BILL_ITEM_UNITS = ['Nos', 'Ltr', 'Kg', 'MT'];

export default function CreateBillPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [hasPremium, setHasPremium] = useState(false);
  const [showNewCustomerDialog, setShowNewCustomerDialog] = useState(false);
  const [showPoNumber, setShowPoNumber] = useState(false);
  const [isEdit, setIsEdit] = useState(false);
  const [editingBill, setEditingBill] = useState<BillWithItems | null>(null);
  const [pageLoading, setPageLoading] = useState(false);
  const [availableInventory, setAvailableInventory] = useState<AvailableInwardItem[]>([]);
  const [selectedInventory, setSelectedInventory] = useState<Record<number, AvailableInwardItem>>({});
  const [availableChallans, setAvailableChallans] = useState<DeliveryChallanWithItems[]>([]);
  const [selectedChallan, setSelectedChallan] = useState<DeliveryChallanWithItems | null>(null);
  const [selectedChallanItems, setSelectedChallanItems] = useState<string[]>([]);
  const [addedChallanItems, setAddedChallanItems] = useState<string[]>([]);
  const [outwardMeta, setOutwardMeta] = useState<Record<number, { status: 'pending' | 'in_process' | 'rejected'; remark: string }>>({});
  const [openUnitIndex, setOpenUnitIndex] = useState<number | null>(null);
  const [invoiceNumberMode, setInvoiceNumberMode] = useState<DocumentNumberMode>('serial');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceNumberPreview, setInvoiceNumberPreview] = useState('');
  const [numberSettingsLoading, setNumberSettingsLoading] = useState(true);
  const [numberSettingsBusy, setNumberSettingsBusy] = useState(false);
  const navigate = useNavigate();
  const { id, draftId } = useParams<{ id: string; draftId: string }>();
  const draftIdRef = useRef<string | null>(draftId || null);
  const restoringDraft = useRef(false);
  const restoredDraftId = useRef<string | null>(null);
  const draftSaveErrorShown = useRef(false);

  const form = useForm<BillForm>({
    defaultValues: {
      customer_name: '',
      customer_address: '',
      customer_gst_number: '',
      customer_email: '',
      bill_date: new Date().toISOString().split('T')[0],
      po_number: '',
      delivery_challan_no: '',
      company_challan_no: '',
      delivery_challan_date: '',
      gst_type: 'cgst_sgst',
      tcs_applicable: false,
      notes: '',
      notes_format: 'paragraph',
      payment_status: 'pending',
      payment_reminder: 'none',
      items: [
        {
          item_name: '',
          hsn_code: '',
          quantity: 1,
          unit: 'Nos' as const,
          unit_price: 0,
          cgst_rate: 9,
          sgst_rate: 9,
          igst_rate: 0,
        },
      ],
    },
  });

  const newCustomerForm = useForm({
    defaultValues: {
      company_name: '',
      gst_number: '',
      address: '',
      contact_person: '',
      contact_phone: '',
      contact_email: '',
    },
  });

  useEffect(() => {
    loadCustomers();
    checkPremium();
    
    if (id) {
      setIsEdit(true);
      loadBill(id);
    }
  }, [id]);

  useEffect(() => {
    if (isEdit || !user?.id) return;
    let active = true;

    const loadNumberSettings = async () => {
      try {
        const settings = await getDocumentNumberSettings();
        const preview = settings.invoice_mode === 'serial'
          ? await getNextBillNo(settings.invoice_last_number)
          : '';
        if (!active) return;
        setInvoiceNumberMode(settings.invoice_mode);
        setInvoiceNumber('');
        setInvoiceNumberPreview(preview);
      } catch (error) {
        console.error('Failed to load invoice number settings:', error);
        toast.error('Could not load invoice number settings');
      } finally {
        if (active) setNumberSettingsLoading(false);
      }
    };

    void loadNumberSettings();
    return () => {
      active = false;
    };
  }, [isEdit, user?.id]);

  useEffect(() => {
    if (!draftId || !user?.id || restoredDraftId.current === draftId) return;

    try {
      const draft = getBillDraft(user.id, draftId);
      if (!draft) {
        toast.error('Bill draft not found');
        navigate('/bills/drafts', { replace: true });
        return;
      }

      restoringDraft.current = true;
      draftIdRef.current = draft.id;
      form.reset(draft.data);
      restoredDraftId.current = draft.id;
      restoringDraft.current = false;
    } catch (error) {
      restoringDraft.current = false;
      console.error('Failed to restore bill draft:', error);
      toast.error('Could not open the saved bill draft');
      navigate('/bills/drafts', { replace: true });
    }
  }, [draftId, form, navigate, user?.id]);

  useEffect(() => {
    if (isEdit || !user?.id) return;
    const subscription = form.watch(() => {
      if (restoringDraft.current) return;
      try {
        const draft = saveBillDraft(user.id, form.getValues(), draftIdRef.current);
        draftIdRef.current = draft.id;
        draftSaveErrorShown.current = false;
      } catch (error) {
        console.error('Failed to save bill draft:', error);
        if (!draftSaveErrorShown.current) {
          toast.error('Could not save this bill as a draft');
          draftSaveErrorShown.current = true;
        }
      }
    });

    return () => subscription.unsubscribe();
  }, [form, isEdit, user?.id]);

  useEffect(() => {
    if (!draftId || !customers.length) return;
    const customer = customers.find((item) => item.company_name === form.getValues('customer_name'));
    if (!customer) return;

    setSelectedCustomerId(customer.id);
    getMyChallansWithItemsByParty(customer.company_name)
      .then((challans) => {
        setAvailableChallans(challans);
        const selected = challans.find((challan) => challan.challan_no === form.getValues('delivery_challan_no'));
        if (!selected) return;
        setSelectedChallan(selected);
        const billItems = form.getValues('items');
        const usedItemIds = new Set<string>();
        billItems.forEach((billItem) => {
          const matchingItem = selected.challan_items.find((challanItem) =>
            !usedItemIds.has(challanItem.id)
            && challanItem.item_name === billItem.item_name
            && (challanItem.hsn_code || '') === billItem.hsn_code
            && Number(challanItem.quantity) === Number(billItem.quantity)
            && (challanItem.unit || 'Nos') === billItem.unit,
          );
          if (matchingItem) usedItemIds.add(matchingItem.id);
        });
        setAddedChallanItems([...usedItemIds]);
      })
      .catch((error) => {
        console.error('Failed to reload delivery challans for draft:', error);
        toast.error('Could not reload delivery challans for this draft');
      });
  }, [customers, draftId, form]);

  const loadBill = async (billId: string) => {
    setPageLoading(true);
    try {
      const bill = await getBillById(billId);
      if (!bill) {
        toast.error('Bill not found');
        navigate('/bills');
        return;
      }
      
      setEditingBill(bill);
      setShowPoNumber(Boolean(bill.po_number));
      setInvoiceNumber(bill.bill_no);
      
      // Populate form with bill data
      form.reset({
        customer_name: bill.customer_name,
        customer_address: bill.customer_address || '',
        customer_gst_number: bill.customer_gst_number || '',
        customer_email: bill.customer_email || '',
        bill_date: bill.bill_date,
        po_number: bill.po_number || '',
        delivery_challan_no: bill.delivery_challan_no || '',
        company_challan_no: bill.company_challan_no || '',
        delivery_challan_date: bill.delivery_challan_date || '',
        gst_type: bill.gst_type as 'cgst_sgst' | 'igst',
        tcs_applicable: bill.tcs_applicable,
        notes: bill.notes || '',
        notes_format: bill.notes_format || 'paragraph',
        payment_status: bill.payment_status,
        payment_reminder: bill.payment_reminder,
        items: bill.bill_items.map(item => ({
          item_name: item.item_name,
          hsn_code: item.hsn_code || '',
          quantity: item.quantity,
          unit: item.unit,
          unit_price: item.unit_price,
          cgst_rate: item.cgst_rate,
          sgst_rate: item.sgst_rate,
          igst_rate: item.igst_rate,
        })),
      });
    } catch (error) {
      console.error('Failed to load bill:', error);
      toast.error('Failed to load bill');
      navigate('/bills');
    } finally {
      setPageLoading(false);
    }
  };

  const checkPremium = async () => {
    try {
      const premium = await checkSubscriptionStatus();
      setHasPremium(premium);
    } catch (error) {
      console.error('Failed to check subscription:', error);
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

  const handleCustomerSelect = (customerId: string) => {
    setSelectedCustomerId(customerId);
    const customer = customers.find((c) => c.id === customerId);
    if (customer) {
      form.setValue('customer_name', customer.company_name);
      form.setValue('customer_address', customer.address || '');
      form.setValue('customer_gst_number', customer.gst_number || '');
      form.setValue('customer_email', customer.contact_email || '');
      getAvailableInwardItems(customer.company_name)
        .then(setAvailableInventory)
        .catch(() => setAvailableInventory([]));
      setSelectedChallan(null);
      setSelectedChallanItems([]);
      setAddedChallanItems([]);
      setAvailableChallans([]);
      form.setValue('delivery_challan_no', '');
      form.setValue('delivery_challan_date', '');
      getMyChallansWithItemsByParty(customer.company_name)
        .then(setAvailableChallans)
        .catch((error) => {
          console.error('Failed to load customer delivery challans:', error);
          toast.error('Failed to load delivery challans for this customer');
        });
    }
  };

  const handleInventorySelect = (index: number, inventoryId: string) => {
    const inventory = availableInventory.find((item) => item.id === inventoryId);
    if (!inventory) return;
    setSelectedInventory((current) => ({ ...current, [index]: inventory }));
    form.setValue(`items.${index}.hsn_code`, inventory.hsn_sac || '');
    form.setValue(`items.${index}.item_name`, inventory.product_name || inventory.description);
    form.setValue(`items.${index}.quantity`, Number(inventory.available_qty));
    form.setValue(`items.${index}.unit`, inventory.material_unit);
    form.setValue(`items.${index}.unit_price`, Number(inventory.material_rate));
  };

  const updateOutwardMeta = (index: number, field: 'status' | 'remark', value: string) => {
    setOutwardMeta((current) => ({
      ...current,
      [index]: { status: current[index]?.status || 'pending', remark: current[index]?.remark || '', [field]: value },
    }));
  };

  const handleAddNewCustomer = async (data: any) => {
    try {
      const newCustomer = await createCustomer(data);
      toast.success('Customer added successfully');
      setCustomers([...customers, newCustomer]);
      setShowNewCustomerDialog(false);
      newCustomerForm.reset();
      handleCustomerSelect(newCustomer.id);
    } catch (error: any) {
      toast.error(error.message || 'Failed to add customer');
    }
  };

  const { fields, append, remove, replace } = useFieldArray({
    control: form.control,
    name: 'items',
  });

  const handleDeliveryChallanSelect = (challanId: string) => {
    const challan = availableChallans.find((candidate) => candidate.id === challanId);
    if (!challan) return;
    setSelectedChallan(challan);
    setSelectedChallanItems([]);
    setAddedChallanItems([]);
    form.setValue('delivery_challan_no', challan.challan_no);
    form.setValue('delivery_challan_date', challan.challan_date);
  };

  const handleAddChallanItems = () => {
    if (!selectedChallan || selectedChallanItems.length === 0) {
      toast.error('Select at least one delivery challan item');
      return;
    }

    const gstType = form.getValues('gst_type');
    const selectedItems = selectedChallan.challan_items
      .filter((item) => selectedChallanItems.includes(item.id))
      .map<BillItemForm>((item) => ({
        item_name: item.item_name,
        hsn_code: item.hsn_code || '',
        quantity: Number(item.quantity),
        unit: item.unit || 'Nos',
        unit_price: 0,
        cgst_rate: gstType === 'cgst_sgst' ? 9 : 0,
        sgst_rate: gstType === 'cgst_sgst' ? 9 : 0,
        igst_rate: gstType === 'igst' ? 18 : 0,
      }));

    const currentItems = form.getValues('items');
    const itemsToKeep = currentItems.filter((item) => item.item_name.trim());
    replace([...itemsToKeep, ...selectedItems]);
    setAddedChallanItems((current) => [...current, ...selectedChallanItems]);
    setSelectedChallanItems([]);
    toast.success(`${selectedItems.length} item(s) added from ${selectedChallan.challan_no}`);
  };

  const calculateLineTotal = (item: BillItemForm) => {
    const gstType = form.watch('gst_type');
    const subtotal = item.quantity * item.unit_price;
    
    if (gstType === 'cgst_sgst') {
      const cgst = (subtotal * item.cgst_rate) / 100;
      const sgst = (subtotal * item.sgst_rate) / 100;
      return subtotal + cgst + sgst;
    } else {
      const igst = (subtotal * item.igst_rate) / 100;
      return subtotal + igst;
    }
  };

  const calculateTotals = () => {
    const items = form.watch('items');
    const gstType = form.watch('gst_type');
    const tcsApplicable = form.watch('tcs_applicable');
    
    let subtotal = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;

    items.forEach((item) => {
      const lineSubtotal = item.quantity * item.unit_price;
      subtotal += lineSubtotal;
      
      if (gstType === 'cgst_sgst') {
        totalCgst += (lineSubtotal * item.cgst_rate) / 100;
        totalSgst += (lineSubtotal * item.sgst_rate) / 100;
      } else {
        totalIgst += (lineSubtotal * item.igst_rate) / 100;
      }
    });

    const gstTotal = gstType === 'cgst_sgst' ? totalCgst + totalSgst : totalIgst;
    const tcsAmount = tcsApplicable ? ((subtotal + gstTotal) * 2) / 100 : 0;
    const grandTotal = subtotal + gstTotal + tcsAmount;

    return {
      subtotal,
      totalCgst,
      totalSgst,
      totalIgst,
      tcsAmount,
      grandTotal,
    };
  };

  const totals = calculateTotals();

  const handleGstTypeChange = (gstType: 'cgst_sgst' | 'igst') => {
    form.setValue('gst_type', gstType);
    const items = form.getValues('items');
    
    items.forEach((_, index) => {
      if (gstType === 'cgst_sgst') {
        form.setValue(`items.${index}.cgst_rate`, 9);
        form.setValue(`items.${index}.sgst_rate`, 9);
        form.setValue(`items.${index}.igst_rate`, 0);
      } else {
        form.setValue(`items.${index}.cgst_rate`, 0);
        form.setValue(`items.${index}.sgst_rate`, 0);
        form.setValue(`items.${index}.igst_rate`, 18);
      }
    });
  };

  const onSubmit = async (data: BillForm) => {
    if (data.items.length === 0) {
      toast.error('Please add at least one item');
      return;
    }
    if (!isEdit && numberSettingsLoading) return;
    if (!isEdit && invoiceNumberMode === 'manual' && !invoiceNumber.trim()) {
      toast.error('Invoice number is required in manual mode');
      return;
    }

    setLoading(true);
    try {
      if (isEdit && id && editingBill) {
        const bill = await updateBill(id, data, editingBill.bill_items, invoiceNumber);
        await saveInventoryOutward(data, bill);
        if (data.payment_reminder === 'now') {
          try {
            await sendPaymentReminderEmail(bill);
          } catch (emailError: any) {
            toast.error(`Bill updated, but email failed: ${emailError.message}`);
            navigate(`/bills/${id}`);
            return;
          }
        }
        toast.success(data.payment_reminder === 'now' ? 'Bill updated and payment reminder sent' : 'Bill updated successfully');
        navigate(`/bills/${id}`);
      } else {
        const bill = await createBill(data, invoiceNumberMode === 'manual' ? invoiceNumber : undefined);
        await saveInventoryOutward(data, bill);
        if (draftIdRef.current && user?.id) {
          deleteBillDraft(user.id, draftIdRef.current);
          draftIdRef.current = null;
        }
        if (data.payment_reminder === 'now') {
          try {
            await sendPaymentReminderEmail(bill);
          } catch (emailError: any) {
            toast.error(`Bill created, but email failed: ${emailError.message}`);
            navigate(`/bills/${bill.id}`);
            return;
          }
        }
        toast.success(data.payment_reminder === 'now' ? 'Bill created and payment reminder sent' : 'Bill created successfully');
        navigate(`/bills/${bill.id}`);
      }
    } catch (error: any) {
      toast.error(error.message || (isEdit ? 'Failed to update bill' : 'Failed to create bill'));
    } finally {
      setLoading(false);
    }
  };

  const toggleInvoiceNumberMode = async () => {
    setNumberSettingsBusy(true);
    try {
      if (invoiceNumberMode === 'serial') {
        await updateDocumentNumberSettings({ invoice_mode: 'manual' });
        setInvoiceNumberMode('manual');
        setInvoiceNumber('');
      } else {
        const currentNumber = invoiceNumber.trim();
        if (!currentNumber) {
          toast.error('Enter an invoice number before switching to serial mode');
          return;
        }
        const nextNumber = getNextDocumentNumber(currentNumber);
        await updateDocumentNumberSettings({
          invoice_mode: 'serial',
          invoice_last_number: currentNumber,
        });
        setInvoiceNumberMode('serial');
        setInvoiceNumberPreview(nextNumber);
      }
    } catch (error) {
      console.error('Failed to update invoice number mode:', error);
      toast.error(error instanceof Error ? error.message : 'Could not update invoice number mode');
    } finally {
      setNumberSettingsBusy(false);
    }
  };

  const handleCancel = () => {
    if (draftIdRef.current && user?.id && !isEdit) {
      try {
        deleteBillDraft(user.id, draftIdRef.current);
        draftIdRef.current = null;
      } catch (error) {
        console.error('Failed to discard bill draft:', error);
        toast.error('Could not discard the bill draft');
        return;
      }
    }
    navigate('/bills');
  };

  const saveInventoryOutward = async (data: BillForm, bill: Bill) => {
    const rows = Object.entries(selectedInventory);
    for (const [indexText, inventory] of rows) {
      const index = Number(indexText);
      const item = data.items[index];
      if (!item) continue;
      const quantityChanged = Number(item.quantity) !== Number(inventory.available_qty);
      const rateChanged = Number(item.unit_price) !== Number(inventory.material_rate);
      const meta = outwardMeta[index];
      if (Number(item.quantity) > Number(inventory.available_qty)) {
        throw new Error(`${inventory.product_name || inventory.description} quantity cannot exceed available inward quantity (${inventory.available_qty})`);
      }
      if ((quantityChanged || rateChanged) && (!meta?.status || !meta.remark.trim())) {
        throw new Error(`Please select status and add a remark for ${inventory.product_name || inventory.description}`);
      }
      await createOutwardForBill({
        billId: bill.id,
        billNo: bill.bill_no,
        outwardDate: data.bill_date,
        inwardId: inventory.inward_id,
        inwardItemId: inventory.id,
        quantity: Number(item.quantity),
        exceptionStatus: meta?.status || 'completed',
        exceptionRemark: String(meta?.remark ?? ''),
      });
    }
  };

  const sendPaymentReminderEmail = async (bill: Bill) => {
    if (!bill.customer_email) {
      throw new Error('Customer email is required to send a payment reminder');
    }

    const [fullBill, company] = await Promise.all([getBillById(bill.id), getMyCompany()]);
    if (!fullBill || !company) {
      throw new Error('Bill or company details are missing for the email');
    }
    const pdfBase64 = await createBillPdfBase64(fullBill, company);

    const { error } = await supabase.functions.invoke('send-payment-email', {
      body: {
        type: 'reminder',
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

    if (error) {
      let message = error.message;
      const response = error.context as Response | undefined;

      if (response) {
        try {
          const responseBody = await response.json();
          message = responseBody.error || message;
        } catch {
          // Keep the original Supabase error when the response is not JSON.
        }
      }

      throw new Error(message);
    }
  };

  const visibleChallanItems = selectedChallan?.challan_items.filter(
    (item) => !addedChallanItems.includes(item.id),
  ) || [];

  return (
    <div className="space-y-6 px-4 md:px-0">
      {pageLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <h1 className="text-2xl md:text-3xl font-bold">{isEdit ? 'Edit Bill' : draftId ? 'Resume Bill Draft' : 'Create Bill'}</h1>
            <Button variant="outline" onClick={handleCancel} className="w-full sm:w-auto">
              Cancel
            </Button>
          </div>

      {/* Add New Customer Dialog - Outside main form */}
      <Dialog open={showNewCustomerDialog} onOpenChange={setShowNewCustomerDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add New Customer</DialogTitle>
            <DialogDescription>Enter customer details to add them to your list</DialogDescription>
          </DialogHeader>
          <Form {...newCustomerForm}>
            <form onSubmit={newCustomerForm.handleSubmit(handleAddNewCustomer)} className="space-y-4">
              <FormField
                control={newCustomerForm.control}
                name="company_name"
                rules={{ required: 'Company name is required' }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Company Name *</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="Enter company name" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={newCustomerForm.control}
                name="gst_number"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>GST Number</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        placeholder="Enter GST number"
                        maxLength={15}
                        onChange={(event) => field.onChange(event.target.value.toUpperCase())}
                      />
                    </FormControl>
                    <GstVerificationControls
                      category="customer"
                      gstNumber={field.value || ''}
                      onVerified={(details: GstVerificationResult) => {
                        const companyName = details.trade_name || details.legal_name;
                        if (companyName && !newCustomerForm.getValues('company_name').trim()) {
                          newCustomerForm.setValue('company_name', companyName, { shouldValidate: true });
                        }
                        const address = [details.address, details.pincode].filter(Boolean).join(', ');
                        if (address && !newCustomerForm.getValues('address').trim()) {
                          newCustomerForm.setValue('address', address, { shouldValidate: true });
                        }
                      }}
                    />
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={newCustomerForm.control}
                name="address"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Address</FormLabel>
                    <FormControl>
                      <Textarea {...field} placeholder="Enter address" rows={2} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={newCustomerForm.control}
                  name="contact_person"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Contact Person</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter contact person" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={newCustomerForm.control}
                  name="contact_phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Contact Phone</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter phone number" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={newCustomerForm.control}
                name="contact_email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contact Email</FormLabel>
                    <FormControl>
                      <Input {...field} type="email" placeholder="Enter email" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowNewCustomerDialog(false)}>
                  Cancel
                </Button>
                <Button type="submit">Add Customer</Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Customer Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Customer Selection Dropdown */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex-1">
                  <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                    Select Customer
                  </label>
                  <Select value={selectedCustomerId} onValueChange={handleCustomerSelect}>
                    <SelectTrigger className="mt-2">
                      <SelectValue placeholder="Select a customer or add new" />
                    </SelectTrigger>
                    <SelectContent>
                      {customers.map((customer) => (
                        <SelectItem key={customer.id} value={customer.id}>
                          {customer.company_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button type="button" variant="outline" className="sm:mt-6 w-full sm:w-auto" onClick={() => setShowNewCustomerDialog(true)}>
                  <UserPlus className="h-4 w-4 mr-2" />
                  Add New
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="customer_name"
                  rules={{ required: 'Customer name is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Customer Name</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter customer name" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="bill_date"
                  rules={{ required: 'Bill date is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Bill Date</FormLabel>
                      <FormControl>
                        <Input {...field} type="date" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <div className="space-y-2">
                  <label htmlFor="invoice-number" className="text-sm font-medium">Invoice No. *</label>
                  <Input
                    id="invoice-number"
                    value={isEdit || invoiceNumberMode === 'manual' ? invoiceNumber : invoiceNumberPreview}
                    onChange={(event) => setInvoiceNumber(event.target.value)}
                    placeholder={invoiceNumberMode === 'manual' || isEdit ? 'Enter invoice number' : 'Generating invoice number...'}
                    readOnly={!isEdit && invoiceNumberMode === 'serial'}
                    disabled={!isEdit && (numberSettingsLoading || numberSettingsBusy)}
                    required
                  />
                </div>
                {!isEdit && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void toggleInvoiceNumberMode()}
                    disabled={numberSettingsLoading || numberSettingsBusy}
                  >
                    {invoiceNumberMode === 'serial' ? 'Convert to manual' : 'Convert to serial'}
                  </Button>
                )}
              </div>

              <FormField
                control={form.control}
                name="company_challan_no"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Company Challan No. (Optional)</FormLabel>
                    <FormControl>
                      <Input {...field} value={field.value || ''} placeholder="Enter company challan number" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* P.O. Number Section */}
              <div className="space-y-4">
                <div className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    id="show-po-number"
                    checked={showPoNumber}
                    onChange={(e) => {
                      setShowPoNumber(e.target.checked);
                      if (!e.target.checked) {
                        form.setValue('po_number', '');
                      }
                    }}
                    className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                  />
                  <label htmlFor="show-po-number" className="text-sm font-medium">
                    Add P.O. Number
                  </label>
                </div>

                {showPoNumber && (
                  <FormField
                    control={form.control}
                    name="po_number"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>P.O. Number</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="Enter purchase order number" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="delivery_challan_no"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Delivery Challan No.</FormLabel>
                      <Select
                        value={selectedChallan?.id || ''}
                        onValueChange={handleDeliveryChallanSelect}
                        disabled={!selectedCustomerId || availableChallans.length === 0}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={
                              !selectedCustomerId
                                ? 'Select a customer first'
                                : availableChallans.length === 0
                                  ? 'No challans for this customer'
                                  : 'Select delivery challan'
                            } />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {availableChallans.map((challan) => (
                            <SelectItem key={challan.id} value={challan.id}>
                              {challan.challan_no} - {new Date(challan.challan_date).toLocaleDateString('en-IN')}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {availableChallans.length === 0 && (
                        <FormControl>
                          <Input
                            {...field}
                            value={field.value || ''}
                            placeholder="Or enter delivery challan number"
                            onChange={(event) => {
                              field.onChange(event);
                              setSelectedChallan(null);
                            }}
                          />
                        </FormControl>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="delivery_challan_date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Delivery Challan Date</FormLabel>
                      <FormControl>
                        <Input {...field} value={field.value || ''} type="date" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {selectedChallan && (
                <div className="space-y-3 rounded-md border p-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-medium">Items from {selectedChallan.challan_no}</p>
                      <p className="text-sm text-muted-foreground">Select the products to add as bill rows. Enter each item price manually.</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleAddChallanItems}
                      disabled={selectedChallanItems.length === 0}
                    >
                      Add Selected Items ({selectedChallanItems.length})
                    </Button>
                  </div>
                  {selectedChallan.challan_items.length === 0 ? (
                    <p className="text-sm text-muted-foreground">This delivery challan has no products.</p>
                  ) : visibleChallanItems.length === 0 ? (
                    <p className="text-sm text-muted-foreground">All products from this delivery challan have been added.</p>
                  ) : (
                    <div className="space-y-2">
                      {visibleChallanItems.map((item) => (
                        <label key={item.id} className="flex cursor-pointer items-start gap-3 rounded-md border p-3">
                          <Checkbox
                            checked={selectedChallanItems.includes(item.id)}
                            onCheckedChange={(checked) => {
                              setSelectedChallanItems((current) => checked
                                ? [...current, item.id]
                                : current.filter((itemId) => itemId !== item.id));
                            }}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium">{item.item_name}</span>
                            <span className="text-sm text-muted-foreground">
                              Qty: {Number(item.quantity)} {item.unit}
                              {item.hsn_code ? ` · HSN: ${item.hsn_code}` : ''}
                              {item.description ? ` · ${item.description}` : ''}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <FormField
                control={form.control}
                name="customer_address"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Customer Address</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="Enter customer address" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="customer_gst_number"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Customer GST Number (Optional)</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="Enter GST number" maxLength={15} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="customer_email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Customer Email (Optional)</FormLabel>
                    <FormControl>
                      <Input {...field} type="email" placeholder="customer@example.com" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* GST Type Selection */}
              <div className="space-y-3 border-t pt-4">
                <Label className="text-sm font-medium">GST Type (Mandatory)</Label>
                <RadioGroup
                  value={form.watch('gst_type')}
                  onValueChange={(value) => handleGstTypeChange(value as 'cgst_sgst' | 'igst')}
                  className="flex flex-col sm:flex-row gap-4"
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="cgst_sgst" id="cgst_sgst" />
                    <Label htmlFor="cgst_sgst" className="cursor-pointer">
                      CGST + SGST (9% + 9% = 18%)
                    </Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="igst" id="igst" />
                    <Label htmlFor="igst" className="cursor-pointer">
                      IGST (18%)
                    </Label>
                  </div>
                </RadioGroup>
              </div>

              {/* TCS Checkbox */}
              <div className="flex items-center space-x-2 border-t pt-4">
                <Checkbox
                  id="tcs_applicable"
                  checked={form.watch('tcs_applicable')}
                  onCheckedChange={(checked) => form.setValue('tcs_applicable', checked as boolean)}
                />
                <Label htmlFor="tcs_applicable" className="cursor-pointer">
                  Apply TCS (2%)
                </Label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Payment Details</CardTitle>
                {!hasPremium && (
                  <Crown className="h-5 w-5 text-orange-500" />
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {!hasPremium && (
                <Alert className="border-orange-500 bg-orange-50 dark:bg-orange-950">
                  <Crown className="h-4 w-4 text-orange-600" />
                  <AlertTitle className="text-orange-900 dark:text-orange-100">Premium Feature</AlertTitle>
                  <AlertDescription className="text-orange-800 dark:text-orange-200">
                    Payment email automation is available only for paid subscribers. 
                    <Button 
                      variant="link" 
                      className="p-0 h-auto ml-1 text-orange-600 hover:text-orange-700"
                      onClick={() =>
                        navigate('/help', {
                          state: {
                            subject: 'Premium access request',
                            message: 'I would like to request premium access for payment email automation. Please contact me with the next steps.',
                          },
                        })
                      }
                    >
                      Upgrade now
                    </Button> to unlock automated payment reminders and confirmations.
                  </AlertDescription>
                </Alert>
              )}

              <div className={`grid gap-4 md:grid-cols-2 ${!hasPremium ? 'opacity-50 pointer-events-none' : ''}`}>
                <FormField
                  control={form.control}
                  name="payment_status"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Payment Status</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value} disabled={!hasPremium}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select payment status" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="pending">Pending</SelectItem>
                          <SelectItem value="paid">Paid</SelectItem>
                          <SelectItem value="unpaid">Unpaid</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="payment_reminder"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Payment Reminder</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value} disabled={!hasPremium}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select reminder period" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          <SelectItem value="now">Now</SelectItem>
                          <SelectItem value="7_days">7 Days</SelectItem>
                          <SelectItem value="30_days">30 Days</SelectItem>
                          <SelectItem value="45_days">45 Days</SelectItem>
                          <SelectItem value="90_days">90 Days</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                )}
              />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Line Items</CardTitle>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const gstType = form.getValues('gst_type');
                  append({
                    item_name: '',
                    hsn_code: '',
                    quantity: 1,
                    unit: 'Nos',
                    unit_price: 0,
                    cgst_rate: gstType === 'cgst_sgst' ? 9 : 0,
                    sgst_rate: gstType === 'cgst_sgst' ? 9 : 0,
                    igst_rate: gstType === 'igst' ? 18 : 0,
                  });
                }}
              >
                <Plus className="mr-2 h-4 w-4" />
                Add Item
              </Button>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0">
                <div className="inline-block min-w-full align-middle">
                  <Table className="w-full min-w-[900px] table-fixed">
                    <colgroup>
                      <col className={form.watch('gst_type') === 'cgst_sgst' ? 'w-[36%]' : 'w-[42%]'} />
                      <col className="w-[9%]" />
                      <col className="w-[7%]" />
                      <col className="w-[7%]" />
                      <col className="w-[10%]" />
                      {form.watch('gst_type') === 'cgst_sgst' ? (
                        <>
                          <col className="w-[6%]" />
                          <col className="w-[6%]" />
                        </>
                      ) : (
                        <col className="w-[6%]" />
                      )}
                      <col className="w-[12%]" />
                      <col className="w-[7%]" />
                    </colgroup>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="whitespace-normal">Item Name</TableHead>
                        <TableHead className="whitespace-normal">HSN Code</TableHead>
                        <TableHead className="whitespace-normal">Qty/Wgt</TableHead>
                        <TableHead>Unit</TableHead>
                        <TableHead className="whitespace-normal">Unit Price</TableHead>
                        {form.watch('gst_type') === 'cgst_sgst' ? (
                          <>
                            <TableHead>CGST %</TableHead>
                            <TableHead>SGST %</TableHead>
                          </>
                        ) : (
                          <TableHead>IGST %</TableHead>
                        )}
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead></TableHead>
                      </TableRow>
                    </TableHeader>
                  <TableBody>
                    {fields.map((field, index) => {
                      const item = form.watch(`items.${index}`);
                      const lineTotal = calculateLineTotal(item);

                      return (
                        <TableRow key={field.id}>
                          <TableCell>
                            {availableInventory.length > 0 && (
                              <Select value={selectedInventory[index]?.id || ''} onValueChange={(value) => handleInventorySelect(index, value)}>
                                <SelectTrigger className="mb-2"><SelectValue placeholder="Select inward item" /></SelectTrigger>
                                <SelectContent>
                                  {availableInventory.map((inventory) => (
                                    <SelectItem key={inventory.id} value={inventory.id}>
                                      {inventory.product_name || inventory.description} ({Number(inventory.available_qty)} {inventory.material_unit})
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                            <div className="flex items-start gap-2">
                              <FormField
                                control={form.control}
                                name={`items.${index}.item_name`}
                                rules={{ required: 'Required' }}
                                render={({ field }) => (
                                  <FormItem className="min-w-0 flex-1">
                                    <FormControl>
                                      <Textarea
                                        {...field}
                                        ref={(element) => {
                                          field.ref(element);
                                          if (element) {
                                            element.style.height = 'auto';
                                            element.style.height = `${element.scrollHeight}px`;
                                          }
                                        }}
                                        rows={1}
                                        placeholder="Item name"
                                        className="min-h-10 resize-none overflow-hidden"
                                        style={{ overflowWrap: 'anywhere' }}
                                        onChange={(event) => {
                                          field.onChange(event);
                                          event.currentTarget.style.height = 'auto';
                                          event.currentTarget.style.height = `${event.currentTarget.scrollHeight}px`;
                                        }}
                                      />
                                    </FormControl>
                                  </FormItem>
                                )}
                              />
                            </div>
                          </TableCell>
                          <TableCell>
                            <FormField
                              control={form.control}
                              name={`items.${index}.hsn_code`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormControl>
                                    <Input {...field} placeholder="HSN" />
                                  </FormControl>
                                </FormItem>
                              )}
                            />
                            {selectedInventory[index] && (Number(item.quantity) !== Number(selectedInventory[index].available_qty) || Number(item.unit_price) !== Number(selectedInventory[index].material_rate)) && (
                              <div className="mt-2 space-y-2 rounded-md border p-2">
                                <Label className="text-xs">Outward status</Label>
                                <Select value={outwardMeta[index]?.status || 'pending'} onValueChange={(value) => updateOutwardMeta(index, 'status', value)}>
                                  <SelectTrigger><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="pending">Pending</SelectItem>
                                    <SelectItem value="in_process">In Process</SelectItem>
                                    <SelectItem value="rejected">Rejected</SelectItem>
                                  </SelectContent>
                                </Select>
                                <Input value={outwardMeta[index]?.remark || ''} onChange={(event) => updateOutwardMeta(index, 'remark', event.target.value)} placeholder="Reason / remark" />
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            <FormField
                              control={form.control}
                              name={`items.${index}.quantity`}
                              rules={{ required: 'Required', min: { value: 0.001, message: 'Min 0.001' } }}
                              render={({ field }) => (
                                <FormItem>
                                  <FormControl>
                                    <Input
                                      {...field}
                                      type="number"
                                      step="0.001"
                                      onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                                    />
                                  </FormControl>
                                </FormItem>
                              )}
                            />
                          </TableCell>
                          <TableCell>
                            <FormField
                              control={form.control}
                              name={`items.${index}.unit`}
                              rules={{ required: 'Required' }}
                              render={({ field }) => (
                                <FormItem>
                                  <Popover
                                    open={openUnitIndex === index}
                                    onOpenChange={(open) => setOpenUnitIndex(open ? index : null)}
                                  >
                                    <PopoverTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        role="combobox"
                                        aria-expanded={openUnitIndex === index}
                                        className="w-full justify-between px-2 font-normal"
                                      >
                                        <span className="truncate">{field.value || 'Select unit'}</span>
                                        <ChevronDown className="ml-1 h-4 w-4 shrink-0 opacity-50" />
                                      </Button>
                                    </PopoverTrigger>
                                    <PopoverContent align="start" className="w-56 p-2">
                                      <div className="space-y-1">
                                        {BILL_ITEM_UNITS.map((unit) => (
                                          <Button
                                            key={unit}
                                            type="button"
                                            variant="ghost"
                                            className="h-9 w-full justify-start"
                                            onClick={() => {
                                              field.onChange(unit);
                                              setOpenUnitIndex(null);
                                            }}
                                          >
                                            {unit}
                                          </Button>
                                        ))}
                                      </div>
                                      <div className="mt-2 border-t pt-2">
                                        <Label htmlFor={`custom-unit-${index}`} className="mb-1 block text-xs text-muted-foreground">
                                          Or enter a custom unit
                                        </Label>
                                        <Input
                                          id={`custom-unit-${index}`}
                                          value={BILL_ITEM_UNITS.includes(field.value) ? '' : field.value}
                                          placeholder="Custom unit"
                                          onChange={(event) => field.onChange(event.target.value)}
                                        />
                                      </div>
                                    </PopoverContent>
                                  </Popover>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </TableCell>
                          <TableCell>
                            <FormField
                              control={form.control}
                              name={`items.${index}.unit_price`}
                              rules={{ required: 'Required', min: { value: 0, message: 'Min 0' } }}
                              render={({ field }) => (
                                <FormItem>
                                  <FormControl>
                                    <Input
                                      {...field}
                                      type="number"
                                      step="0.01"
                                      onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                                    />
                                  </FormControl>
                                </FormItem>
                              )}
                            />
                          </TableCell>
                          {form.watch('gst_type') === 'cgst_sgst' ? (
                            <>
                              <TableCell>
                                <FormField
                                  control={form.control}
                                  name={`items.${index}.cgst_rate`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormControl>
                                        <Input
                                          {...field}
                                          type="number"
                                          step="0.01"
                                          disabled
                                          onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                                        />
                                      </FormControl>
                                    </FormItem>
                                  )}
                                />
                              </TableCell>
                              <TableCell>
                                <FormField
                                  control={form.control}
                                  name={`items.${index}.sgst_rate`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormControl>
                                        <Input
                                          {...field}
                                          type="number"
                                          step="0.01"
                                          disabled
                                          onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                                        />
                                      </FormControl>
                                    </FormItem>
                                  )}
                                />
                              </TableCell>
                            </>
                          ) : (
                            <TableCell>
                              <FormField
                                control={form.control}
                                name={`items.${index}.igst_rate`}
                                render={({ field }) => (
                                  <FormItem>
                                    <FormControl>
                                      <Input
                                        {...field}
                                        type="number"
                                        step="0.01"
                                        disabled
                                        onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                                      />
                                    </FormControl>
                                  </FormItem>
                                )}
                              />
                            </TableCell>
                          )}
                          <TableCell className="text-right font-medium">₹{lineTotal.toFixed(2)}</TableCell>
                          <TableCell>
                            {fields.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => remove(index)}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                </div>
              </div>

              <div className="mt-6 flex justify-end">
                <div className="w-full max-w-sm space-y-2">
                  <div className="flex justify-between text-sm">
                    <span>Subtotal:</span>
                    <span className="font-medium">₹{totals.subtotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span>Subtotal:</span>
                    <span className="font-medium">₹{totals.subtotal.toFixed(2)}</span>
                  </div>
                  {form.watch('gst_type') === 'cgst_sgst' ? (
                    <>
                      <div className="flex justify-between text-sm">
                        <span>Total CGST (9%):</span>
                        <span className="font-medium">₹{totals.totalCgst.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span>Total SGST (9%):</span>
                        <span className="font-medium">₹{totals.totalSgst.toFixed(2)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between text-sm">
                      <span>Total IGST (18%):</span>
                      <span className="font-medium">₹{totals.totalIgst.toFixed(2)}</span>
                    </div>
                  )}
                  {form.watch('tcs_applicable') && (
                    <div className="flex justify-between text-sm">
                      <span>TCS (2%):</span>
                      <span className="font-medium">₹{totals.tcsAmount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-lg font-bold border-t pt-2">
                    <span>Grand Total:</span>
                    <span>₹{totals.grandTotal.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 border-t pt-6">
                <div className="grid gap-4 md:grid-cols-[180px_1fr] md:items-start">
                  <FormField
                    control={form.control}
                    name="notes_format"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Note Type (Optional)</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select note type" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="paragraph">Paragraph</SelectItem>
                            <SelectItem value="bullet">Bullet Points</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="notes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Note</FormLabel>
                        <FormControl>
                          <Textarea
                            {...field}
                            rows={3}
                            placeholder={form.watch('notes_format') === 'bullet'
                              ? 'Add one point per line'
                              : 'Add an optional note for this bill'}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col sm:flex-row justify-end gap-2">
            <Button type="button" variant="outline" onClick={handleCancel} className="w-full sm:w-auto">
              Cancel
            </Button>
            <Button type="submit" disabled={loading || (!isEdit && numberSettingsLoading)} className="w-full sm:w-auto">
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? 'Update Bill' : 'Create Bill'}
            </Button>
          </div>
        </form>
      </Form>
        </>
      )}
    </div>
  );
}
