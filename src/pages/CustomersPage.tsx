import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { getMyCustomers, createCustomer, updateCustomer, deleteCustomer } from '@/db/api';
import { Skeleton } from '@/components/ui/skeleton';
import { BadgeCheck, Building2, ContactRound, Edit, Mail, Phone, Plus, Search, Trash2, UsersRound } from 'lucide-react';
import { toast } from 'sonner';
import { useForm } from 'react-hook-form';
import type { Customer } from '@/types';
import GstVerificationControls from '@/components/common/GstVerificationControls';
import type { GstVerificationResult } from '@/lib/gstVerification';

export default function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const form = useForm({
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
  }, []);

  const loadCustomers = async () => {
    try {
      const data = await getMyCustomers();
      setCustomers(data);
    } catch (error) {
      console.error('Failed to load customers:', error);
      toast.error('Failed to load customers');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenDialog = (customer?: Customer) => {
    if (customer) {
      setEditingCustomer(customer);
      form.reset({
        company_name: customer.company_name,
        gst_number: customer.gst_number || '',
        address: customer.address || '',
        contact_person: customer.contact_person || '',
        contact_phone: customer.contact_phone || '',
        contact_email: customer.contact_email || '',
      });
    } else {
      setEditingCustomer(null);
      form.reset({
        company_name: '',
        gst_number: '',
        address: '',
        contact_person: '',
        contact_phone: '',
        contact_email: '',
      });
    }
    setDialogOpen(true);
  };

  const handleSubmit = async (data: any) => {
    try {
      if (editingCustomer) {
        await updateCustomer(editingCustomer.id, data);
        toast.success('Customer updated successfully');
      } else {
        await createCustomer(data);
        toast.success('Customer created successfully');
      }
      setDialogOpen(false);
      loadCustomers();
    } catch (error: any) {
      toast.error(error.message || 'Failed to save customer');
    }
  };

  const handleDelete = async (customerId: string) => {
    if (!confirm('Are you sure you want to delete this customer?')) return;

    try {
      await deleteCustomer(customerId);
      toast.success('Customer deleted successfully');
      loadCustomers();
    } catch (error: any) {
      toast.error(error.message || 'Failed to delete customer');
    }
  };

  const filteredCustomers = customers.filter((customer) => {
    const query = searchTerm.trim().toLowerCase();
    return !query || [
      customer.company_name,
      customer.gst_number,
      customer.contact_person,
      customer.contact_phone,
      customer.contact_email,
    ].some((value) => value?.toLowerCase().includes(query));
  });

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-9 w-48 bg-muted" />
          <Skeleton className="h-10 w-48 bg-muted" />
        </div>
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-32 bg-muted" />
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="mb-1 text-sm font-medium text-primary">Business relationships</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Customers</h1>
          <p className="mt-1 text-sm text-muted-foreground">Keep customer details and GST information organized.</p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => handleOpenDialog()} className="h-10 self-start rounded-lg bg-amber-400 px-4 font-semibold text-slate-950 hover:bg-amber-300 sm:self-auto">
              <Plus className="h-4 w-4" />
              Add customer
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{editingCustomer ? 'Edit Customer' : 'Add New Customer'}</DialogTitle>
              <DialogDescription>
                {editingCustomer ? 'Update customer details' : 'Enter customer details to add them to your list'}
              </DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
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
                  control={form.control}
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
                          const currentName = form.getValues('company_name').trim();
                          const companyName = details.trade_name || details.legal_name;
                          if (!currentName || (details.trade_name && currentName === details.legal_name?.trim())) {
                            if (companyName) form.setValue('company_name', companyName, { shouldValidate: true });
                          }
                          const address = [details.address, details.pincode].filter(Boolean).join(', ');
                          if (address && !form.getValues('address').trim()) {
                            form.setValue('address', address, { shouldValidate: true });
                          }
                        }}
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="address"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Address</FormLabel>
                      <FormControl>
                        <Textarea {...field} placeholder="Enter address" rows={3} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="contact_person"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Contact Person</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="Enter contact person name" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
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
                  control={form.control}
                  name="contact_email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Contact Email</FormLabel>
                      <FormControl>
                        <Input {...field} type="email" placeholder="Enter email address" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit">
                    {editingCustomer ? 'Update' : 'Create'}
                  </Button>
                </div>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      <section aria-label="Customer summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <DirectoryMetric
          title="Total customers"
          value={customers.length}
          detail="In your customer directory"
          icon={<UsersRound className="h-5 w-5" />}
          color="teal"
        />
        <DirectoryMetric
          title="GST registered"
          value={customers.filter((customer) => Boolean(customer.gst_number)).length}
          detail="Customers with a GSTIN"
          icon={<BadgeCheck className="h-5 w-5" />}
          color="green"
        />
        <DirectoryMetric
          title="Contact details"
          value={customers.filter((customer) => Boolean(customer.contact_phone || customer.contact_email)).length}
          detail="Customers with phone or email"
          icon={<ContactRound className="h-5 w-5" />}
          color="amber"
        />
      </section>

      <Card className="overflow-hidden">
        <CardHeader className="gap-4 border-b px-5 py-5 sm:px-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-lg">Customer directory</CardTitle>
              <CardDescription className="mt-1">
                {filteredCustomers.length} {filteredCustomers.length === 1 ? 'customer' : 'customers'} shown
              </CardDescription>
            </div>
            <div className="relative w-full sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search customers"
                placeholder="Search customers..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                className="h-10 rounded-lg bg-muted/40 pl-9"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-5">
          {customers.length === 0 ? (
            <div className="rounded-xl border border-dashed py-12 text-center">
              <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <Building2 className="h-6 w-6 text-muted-foreground" />
              </span>
              <p className="font-semibold">No customers added yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Add a customer to keep their business details close at hand.</p>
              <Button onClick={() => handleOpenDialog()} className="mt-4 rounded-lg bg-amber-400 font-semibold text-slate-950 hover:bg-amber-300">
                <Plus className="h-4 w-4" /> Add your first customer
              </Button>
            </div>
          ) : filteredCustomers.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No customers match “{searchTerm}”. Try a different name, GSTIN, phone, or email.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="min-w-[220px]">Company</TableHead>
                    <TableHead className="min-w-[150px]">GST number</TableHead>
                    <TableHead className="min-w-[150px]">Contact person</TableHead>
                    <TableHead className="min-w-[150px]">Phone</TableHead>
                    <TableHead className="min-w-[200px]">Email</TableHead>
                    <TableHead className="w-[100px] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredCustomers.map((customer) => (
                    <TableRow key={customer.id} className="transition-colors hover:bg-muted/30">
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-xs font-bold text-teal-800 dark:bg-teal-950 dark:text-teal-200">
                            {customer.company_name.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-foreground">{customer.company_name}</span>
                            <span className="mt-0.5 block max-w-[260px] truncate text-xs text-muted-foreground">{customer.address || 'No address added'}</span>
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {customer.gst_number ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <BadgeCheck className="h-3.5 w-3.5" />{customer.gst_number}
                          </span>
                        ) : <span className="text-sm text-muted-foreground">Not added</span>}
                      </TableCell>
                      <TableCell className="text-sm">{customer.contact_person || <span className="text-muted-foreground">Not added</span>}</TableCell>
                      <TableCell className="text-sm">
                        {customer.contact_phone ? <span className="inline-flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-muted-foreground" />{customer.contact_phone}</span> : <span className="text-muted-foreground">Not added</span>}
                      </TableCell>
                      <TableCell className="text-sm">
                        {customer.contact_email ? <span className="inline-flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-muted-foreground" />{customer.contact_email}</span> : <span className="text-muted-foreground">Not added</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleOpenDialog(customer)} title="Edit customer" aria-label={`Edit ${customer.company_name}`}>
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => handleDelete(customer.id)} title="Delete customer" aria-label={`Delete ${customer.company_name}`}>
                            <Trash2 className="h-4 w-4" />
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
    </div>
  );
}

function DirectoryMetric({
  title,
  value,
  detail,
  icon,
  color,
}: {
  title: string;
  value: number;
  detail: string;
  icon: React.ReactNode;
  color: 'teal' | 'green' | 'amber';
}) {
  const colorStyles = {
    teal: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200',
    green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
  };

  return (
    <Card>
      <CardContent className="flex items-start justify-between p-5">
        <div>
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
          <p className="mt-3 text-3xl font-bold tracking-tight">{value}</p>
          <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        </div>
        <span className={`rounded-lg p-2.5 ${colorStyles[color]}`}>{icon}</span>
      </CardContent>
    </Card>
  );
}
