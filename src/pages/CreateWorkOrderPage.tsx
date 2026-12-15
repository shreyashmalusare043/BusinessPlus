import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Loader2, ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { createWorkOrder } from '@/db/workOrder';
import { getMyCustomers } from '@/db/api';
import type { WorkOrderForm, Customer } from '@/types';

export default function CreateWorkOrderPage() {
  const [loading, setLoading] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const navigate = useNavigate();

  const form = useForm<WorkOrderForm>({
    defaultValues: {
      company_name: '',
      customer_id: '',
      job_name: '',
      rate_per_piece: 0,
      total_value: 0,
      quantity_ordered: 0,
      quantity_returned: 0,
      work_start_date: new Date().toISOString().split('T')[0],
      completion_date: '',
      status: 'pending',
      notes: '',
      items: [{
        item_name: '',
        quantity_ordered: 0,
        quantity_returned: 0,
        rate_per_piece: 0,
        total_value: 0,
      }],
    },
  });
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'items',
  });
  const items = form.watch('items') || [];
  const totalQuantity = items.reduce((total, item) => total + (Number(item.quantity_ordered) || 0), 0);
  const totalValue = items.reduce((total, item) =>
    total + (Number(item.quantity_ordered) || 0) * (Number(item.rate_per_piece) || 0), 0);

  useEffect(() => {
    const loadCustomers = async () => {
      const customerList = await getMyCustomers();
      setCustomers(customerList);
    };
    loadCustomers();
  }, []);

  // Auto-fill company name when customer is selected
  const handleCustomerChange = (customerId: string) => {
    const selectedCustomer = customers.find((c) => c.id === customerId);
    if (selectedCustomer) {
      form.setValue('company_name', selectedCustomer.company_name);
    }
  };

  const onSubmit = async (data: WorkOrderForm) => {
    setLoading(true);
    try {
      const items = (data.items || []).map((item) => ({
        ...item,
        total_value: Number(item.quantity_ordered) * Number(item.rate_per_piece),
      }));
      const quantityOrdered = items.reduce((total, item) => total + item.quantity_ordered, 0);
      const quantityReturned = items.reduce((total, item) => total + item.quantity_returned, 0);
      const totalValue = items.reduce((total, item) => total + item.total_value, 0);
      const workOrder = await createWorkOrder({
        ...data,
        items,
        job_name: items.map((item) => item.item_name.trim()).join(', '),
        rate_per_piece: quantityOrdered > 0 ? totalValue / quantityOrdered : 0,
        quantity_ordered: quantityOrdered,
        quantity_returned: quantityReturned,
        total_value: totalValue,
      });
      if (workOrder) {
        toast.success('Work order created successfully!');
        navigate('/work-orders');
      } else {
        toast.error('Failed to create work order');
      }
    } catch (error: any) {
      toast.error(error.message || 'Failed to create work order');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-6">
      <div className="flex items-center gap-2 sm:gap-4">
        <Button variant="ghost" size="icon" onClick={() => navigate('/work-orders')} className="shrink-0">
          <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
        </Button>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl md:text-3xl font-bold truncate">Create Work Order</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">Add a new work order to track</p>
        </div>
      </div>

      <Card>
        <CardHeader className="px-4 sm:px-6 py-4 sm:py-6">
          <CardTitle className="text-lg sm:text-xl">Work Order Details</CardTitle>
          <CardDescription className="text-xs sm:text-sm">Fill in the work order information</CardDescription>
        </CardHeader>
        <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 sm:space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                {/* Customer Selection */}
                <FormField
                  control={form.control}
                  name="customer_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Customer (Optional)</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={(value) => {
                          field.onChange(value);
                          handleCustomerChange(value);
                        }}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select customer" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {customers.map((customer) => (
                            <SelectItem key={customer.id} value={customer.id}>
                              {customer.company_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Company Name */}
                <FormField
                  control={form.control}
                  name="company_name"
                  rules={{ required: 'Company name is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Company Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="Enter company name" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Work Start Date */}
                <FormField
                  control={form.control}
                  name="work_start_date"
                  rules={{ required: 'Work start date is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Work Start Date *</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Completion Date */}
                <FormField
                  control={form.control}
                  name="completion_date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Completion Date</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Status */}
                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Status *</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select status" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="pending">Pending</SelectItem>
                          <SelectItem value="in_progress">In Progress</SelectItem>
                          <SelectItem value="completed">Completed</SelectItem>
                          <SelectItem value="cancelled">Cancelled</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0">
                  <div>
                    <CardTitle className="text-base sm:text-lg">Work Order Items</CardTitle>
                    <CardDescription>Add each job item with its own quantity and rate.</CardDescription>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => append({
                      item_name: '',
                      quantity_ordered: 0,
                      quantity_returned: 0,
                      rate_per_piece: 0,
                      total_value: 0,
                    })}
                  >
                    <Plus className="mr-2 h-4 w-4" />Add Item
                  </Button>
                </CardHeader>
                <CardContent className="space-y-4">
                  {fields.map((field, index) => {
                    const quantity = Number(items[index]?.quantity_ordered) || 0;
                    const rate = Number(items[index]?.rate_per_piece) || 0;
                    return (
                      <div key={field.id} className="grid grid-cols-1 gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_auto]">
                        <FormField
                          control={form.control}
                          name={`items.${index}.item_name`}
                          rules={{ required: 'Item name is required' }}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Item Name *</FormLabel>
                              <FormControl><Input placeholder="e.g., Round Bar" {...field} /></FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name={`items.${index}.quantity_ordered`}
                          rules={{ required: 'Quantity is required', min: { value: 0.01, message: 'Quantity must be greater than zero' } }}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Quantity *</FormLabel>
                              <FormControl>
                                <Input {...field} type="number" min="0.01" step="0.01" onChange={(event) => field.onChange(Number(event.target.value) || 0)} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name={`items.${index}.rate_per_piece`}
                          rules={{ required: 'Rate is required', min: { value: 0, message: 'Rate cannot be negative' } }}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Rate / Piece (₹) *</FormLabel>
                              <FormControl>
                                <Input {...field} type="number" min="0" step="0.01" onChange={(event) => field.onChange(Number(event.target.value) || 0)} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name={`items.${index}.quantity_returned`}
                          rules={{
                            min: { value: 0, message: 'Returned quantity cannot be negative' },
                            max: { value: quantity, message: 'Cannot exceed ordered quantity' },
                          }}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Qty Returned</FormLabel>
                              <FormControl>
                                <Input {...field} type="number" min="0" max={quantity} step="0.01" onChange={(event) => field.onChange(Number(event.target.value) || 0)} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <div className="flex items-end justify-between gap-3 lg:flex-col lg:justify-end">
                          <div>
                            <p className="text-xs text-muted-foreground">Line Total</p>
                            <p className="font-semibold">₹{(quantity * rate).toFixed(2)}</p>
                          </div>
                          <Button type="button" variant="ghost" size="icon" disabled={fields.length === 1} onClick={() => remove(index)} aria-label={`Remove item ${index + 1}`}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                  <div className="flex flex-wrap justify-end gap-x-6 gap-y-2 border-t pt-3 text-sm">
                    <span>Total Quantity: <strong>{totalQuantity}</strong></span>
                    <span>Total Value: <strong>₹{totalValue.toFixed(2)}</strong></span>
                  </div>
                </CardContent>
              </Card>

              {/* Notes */}
              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-sm sm:text-base">Notes</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Add any additional notes or comments..."
                        className="min-h-20 sm:min-h-24 text-sm sm:text-base"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 pt-2">
                <Button type="submit" disabled={loading} className="w-full sm:w-auto">
                  {loading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    'Create Work Order'
                  )}
                </Button>
                <Button 
                  type="button" 
                  variant="outline" 
                  onClick={() => navigate('/work-orders')}
                  className="w-full sm:w-auto"
                >
                  Cancel
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
