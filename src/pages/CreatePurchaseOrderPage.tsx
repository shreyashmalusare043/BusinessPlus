import { Loader2, Plus, Trash2, TruckIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { createPurchaseOrder, createSupplier, getMySuppliers } from '@/db/api';
import type { PurchaseOrderForm, PurchaseOrderItemForm, Supplier } from '@/types';
import GstVerificationControls from '@/components/common/GstVerificationControls';
import type { GstVerificationResult } from '@/lib/gstVerification';

export default function CreatePurchaseOrderPage() {
  const [loading, setLoading] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  const [showNewSupplierDialog, setShowNewSupplierDialog] = useState(false);
  const navigate = useNavigate();

  const form = useForm<PurchaseOrderForm>({
    defaultValues: {
      supplier_name: '',
      supplier_contact: '',
      supplier_address: '',
      supplier_gst_number: '',
      invoice_no: '',
      po_date: new Date().toISOString().split('T')[0],
      payment_status: 'unpaid',
      classification: 'expense',
      gst_type: 'cgst_sgst',
      items: [
        {
          item_name: '',
          hsn_code: '',
          quantity: 1,
          unit_price: 0,
          cgst_rate: 9,
          sgst_rate: 9,
          igst_rate: 0,
        },
      ],
    },
  });

  const newSupplierForm = useForm({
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
    loadSuppliers();
  }, []);

  const loadSuppliers = async () => {
    try {
      const data = await getMySuppliers();
      setSuppliers(data);
    } catch (error) {
      console.error('Failed to load suppliers:', error);
    }
  };

  const handleSupplierSelect = (supplierId: string) => {
    setSelectedSupplierId(supplierId);
    const supplier = suppliers.find((s) => s.id === supplierId);
    if (supplier) {
      form.setValue('supplier_name', supplier.company_name);
      form.setValue('supplier_address', supplier.address || '');
      form.setValue('supplier_gst_number', supplier.gst_number || '');
      form.setValue('supplier_contact', supplier.contact_phone || '');
    }
  };

  const handleAddNewSupplier = async (data: any) => {
    try {
      const newSupplier = await createSupplier(data);
      toast.success('Supplier added successfully');
      setSuppliers([...suppliers, newSupplier]);
      setShowNewSupplierDialog(false);
      newSupplierForm.reset();
      handleSupplierSelect(newSupplier.id);
    } catch (error: any) {
      toast.error(error.message || 'Failed to add supplier');
    }
  };

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'items',
  });

  const calculateLineTotal = (item: PurchaseOrderItemForm) => {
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
    return {
      subtotal,
      totalCgst,
      totalSgst,
      totalIgst,
      grandTotal: subtotal + gstTotal,
    };
  };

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

  const totals = calculateTotals();

  const onSubmit = async (data: PurchaseOrderForm) => {
    if (data.items.length === 0) {
      toast.error('Please add at least one item');
      return;
    }

    setLoading(true);
    try {
      const po = await createPurchaseOrder(data);
      toast.success('Purchase order created successfully');
      navigate(`/purchase-orders/${po.id}`);
    } catch (error: any) {
      toast.error(error.message || 'Failed to create purchase order');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 px-4 md:px-0">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <h1 className="text-2xl md:text-3xl font-bold">Create Purchase Order</h1>
        <Button variant="outline" onClick={() => navigate('/purchase-orders')} className="w-full sm:w-auto">
          Cancel
        </Button>
      </div>

      {/* Add New Supplier Dialog - Outside main form */}
      <Dialog open={showNewSupplierDialog} onOpenChange={setShowNewSupplierDialog}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add New Supplier</DialogTitle>
            <DialogDescription>Enter supplier details to add them to your list</DialogDescription>
          </DialogHeader>
          <Form {...newSupplierForm}>
            <form onSubmit={newSupplierForm.handleSubmit(handleAddNewSupplier)} className="space-y-4">
              <FormField
                control={newSupplierForm.control}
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
                control={newSupplierForm.control}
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
                      category="supplier"
                      gstNumber={field.value || ''}
                      onVerified={(details: GstVerificationResult) => {
                        const companyName = details.trade_name || details.legal_name;
                        if (companyName && !newSupplierForm.getValues('company_name').trim()) {
                          newSupplierForm.setValue('company_name', companyName, { shouldValidate: true });
                        }
                        const address = [details.address, details.pincode].filter(Boolean).join(', ');
                        if (address && !newSupplierForm.getValues('address').trim()) {
                          newSupplierForm.setValue('address', address, { shouldValidate: true });
                        }
                      }}
                    />
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={newSupplierForm.control}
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  control={newSupplierForm.control}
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
                  control={newSupplierForm.control}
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
                control={newSupplierForm.control}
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
              <div className="flex flex-col sm:flex-row justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowNewSupplierDialog(false)} className="w-full sm:w-auto">
                  Cancel
                </Button>
                <Button type="submit" className="w-full sm:w-auto">Add Supplier</Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Supplier Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Supplier Selection Dropdown */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex-1">
                  <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                    Select Supplier
                  </label>
                  <Select value={selectedSupplierId} onValueChange={handleSupplierSelect}>
                    <SelectTrigger className="mt-2">
                      <SelectValue placeholder="Select a supplier or add new" />
                    </SelectTrigger>
                    <SelectContent>
                      {suppliers.map((supplier) => (
                        <SelectItem key={supplier.id} value={supplier.id}>
                          {supplier.company_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button type="button" variant="outline" className="sm:mt-6 w-full sm:w-auto" onClick={() => setShowNewSupplierDialog(true)}>
                  <TruckIcon className="h-4 w-4 mr-2" />
                  Add New
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="supplier_name"
                  rules={{ required: 'Supplier name is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Supplier Name</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter supplier name" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="po_date"
                  rules={{ required: 'PO date is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>PO Date</FormLabel>
                      <FormControl>
                        <Input {...field} type="date" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="classification"
                  rules={{ required: 'Classification is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Order Classification</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select classification" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="expense">Expense</SelectItem>
                          <SelectItem value="stock">Stock</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="payment_status"
                  rules={{ required: 'Payment status is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Payment Status</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select payment status" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="paid">Paid</SelectItem>
                          <SelectItem value="unpaid">Unpaid</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="invoice_no"
                  rules={{ required: 'Supplier invoice number is required', validate: (value) => !!value.trim() || 'Supplier invoice number is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Supplier Invoice Number *</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter supplier's invoice number" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="supplier_contact"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Contact Number</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter contact number" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="supplier_gst_number"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>GST Number</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter GST number" maxLength={15} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="supplier_address"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Supplier Address</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Enter supplier address" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>GST Settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                control={form.control}
                name="gst_type"
                rules={{ required: 'GST type is required' }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>GST Type</FormLabel>
                    <div className="flex gap-4 mt-3">
                      <div className="flex items-center space-x-2">
                        <input
                          type="radio"
                          id="cgst_sgst"
                          value="cgst_sgst"
                          checked={field.value === 'cgst_sgst'}
                          onChange={() => handleGstTypeChange('cgst_sgst')}
                          className="w-4 h-4"
                        />
                        <label htmlFor="cgst_sgst" className="text-sm cursor-pointer">
                          CGST (9%) + SGST (9%)
                        </label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <input
                          type="radio"
                          id="igst"
                          value="igst"
                          checked={field.value === 'igst'}
                          onChange={() => handleGstTypeChange('igst')}
                          className="w-4 h-4"
                        />
                        <label htmlFor="igst" className="text-sm cursor-pointer">
                          IGST (18%)
                        </label>
                      </div>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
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
                    unit_price: 0,
                    cgst_rate: gstType === 'cgst_sgst' ? 9 : 0,
                    sgst_rate: gstType === 'cgst_sgst' ? 9 : 0,
                    igst_rate: gstType === 'igst' ? 18 : 0,
                  });
                }}
                className="w-full sm:w-auto"
              >
                <Plus className="mr-2 h-4 w-4" />
                Add Item
              </Button>
            </CardHeader>
            <CardContent>
              {/* Mobile: Card-based layout */}
              <div className="block md:hidden space-y-4">
                {fields.map((field, index) => {
                  const item = form.watch(`items.${index}`);
                  const lineTotal = calculateLineTotal(item);

                  return (
                    <Card key={field.id} className="border-2">
                      <CardContent className="p-4 space-y-3">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-sm font-bold text-muted-foreground">Item #{index + 1}</span>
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
                        </div>
                        
                        <FormField
                          control={form.control}
                          name={`items.${index}.item_name`}
                          rules={{ required: 'Required' }}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Item Name *</FormLabel>
                              <FormControl>
                                <Input {...field} placeholder="Item name" />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        
                        <FormField
                          control={form.control}
                          name={`items.${index}.hsn_code`}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>HSN Code</FormLabel>
                              <FormControl>
                                <Input {...field} placeholder="HSN" />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        
                        <div className="grid grid-cols-2 gap-3">
                          <FormField
                            control={form.control}
                            name={`items.${index}.quantity`}
                            rules={{ required: 'Required', min: { value: 0.01, message: 'Min 0.01' } }}
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Quantity *</FormLabel>
                                <FormControl>
                                  <Input
                                    {...field}
                                    type="number"
                                    step="0.01"
                                    onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          
                          <FormField
                            control={form.control}
                            name={`items.${index}.unit_price`}
                            rules={{ required: 'Required', min: { value: 0, message: 'Min 0' } }}
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Unit Price *</FormLabel>
                                <FormControl>
                                  <Input
                                    {...field}
                                    type="number"
                                    step="0.01"
                                    onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                        
                        <div className="grid grid-cols-2 gap-3">
                          <FormField
                            control={form.control}
                            name={`items.${index}.cgst_rate`}
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>CGST %</FormLabel>
                                <FormControl>
                                  <Input
                                    {...field}
                                    type="number"
                                    step="0.01"
                                    onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          
                          <FormField
                            control={form.control}
                            name={`items.${index}.sgst_rate`}
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>SGST %</FormLabel>
                                <FormControl>
                                  <Input
                                    {...field}
                                    type="number"
                                    step="0.01"
                                    onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                        
                        <div className="pt-2 border-t">
                          <div className="flex justify-between items-center">
                            <span className="text-sm font-semibold">Line Total:</span>
                            <span className="text-lg font-bold text-primary">₹{lineTotal.toFixed(2)}</span>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              {/* Desktop: Table layout */}
              <div className="hidden md:block overflow-x-auto">
                <div className="inline-block min-w-full align-middle">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="min-w-[150px]">Item Name</TableHead>
                        <TableHead className="min-w-[100px]">HSN Code</TableHead>
                        <TableHead className="w-24 min-w-[80px]">Qty</TableHead>
                        <TableHead className="w-32 min-w-[100px]">Unit Price</TableHead>
                        {form.watch('gst_type') === 'cgst_sgst' ? (
                          <>
                            <TableHead className="w-24 min-w-[80px]">CGST %</TableHead>
                            <TableHead className="w-24 min-w-[80px]">SGST %</TableHead>
                          </>
                        ) : (
                          <TableHead className="w-24 min-w-[80px]">IGST %</TableHead>
                        )}
                        <TableHead className="text-right min-w-[100px]">Total</TableHead>
                        <TableHead className="w-16 min-w-[60px]"></TableHead>
                      </TableRow>
                    </TableHeader>
                  <TableBody>
                    {fields.map((field, index) => {
                      const item = form.watch(`items.${index}`);
                      const lineTotal = calculateLineTotal(item);

                      return (
                        <TableRow key={field.id}>
                          <TableCell>
                            <FormField
                              control={form.control}
                              name={`items.${index}.item_name`}
                              rules={{ required: 'Required' }}
                              render={({ field }) => (
                                <FormItem>
                                  <FormControl>
                                    <Input {...field} placeholder="Item name" />
                                  </FormControl>
                                </FormItem>
                              )}
                            />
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
                          </TableCell>
                          <TableCell>
                            <FormField
                              control={form.control}
                              name={`items.${index}.quantity`}
                              rules={{ required: 'Required', min: { value: 0.01, message: 'Min 0.01' } }}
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
                          <TableCell>
                            {form.watch('gst_type') === 'cgst_sgst' ? (
                              <>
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
                              </>
                            ) : (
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
                            )}
                          </TableCell>
                          {form.watch('gst_type') === 'cgst_sgst' && (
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
                  <div className="flex justify-between text-lg font-bold border-t pt-2">
                    <span>Grand Total:</span>
                    <span>₹{totals.grandTotal.toFixed(2)}</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col sm:flex-row justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => navigate('/purchase-orders')} className="w-full sm:w-auto">
              Cancel
            </Button>
            <Button type="submit" disabled={loading} className="w-full sm:w-auto">
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create Purchase Order
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
}
