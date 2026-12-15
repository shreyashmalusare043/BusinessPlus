import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { getMySuppliers, createSupplier, updateSupplier, deleteSupplier } from '@/db/api';
import { Skeleton } from '@/components/ui/skeleton';
import { BadgeCheck, Building2, ContactRound, Edit, Mail, Phone, Plus, Search, Trash2, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { useForm } from 'react-hook-form';
import type { Supplier } from '@/types';
import GstVerificationControls from '@/components/common/GstVerificationControls';
import type { GstVerificationResult } from '@/lib/gstVerification';

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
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
    loadSuppliers();
  }, []);

  const loadSuppliers = async () => {
    try {
      const data = await getMySuppliers();
      setSuppliers(data);
    } catch (error) {
      console.error('Failed to load suppliers:', error);
      toast.error('Failed to load suppliers');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenDialog = (supplier?: Supplier) => {
    if (supplier) {
      setEditingSupplier(supplier);
      form.reset({
        company_name: supplier.company_name,
        gst_number: supplier.gst_number || '',
        address: supplier.address || '',
        contact_person: supplier.contact_person || '',
        contact_phone: supplier.contact_phone || '',
        contact_email: supplier.contact_email || '',
      });
    } else {
      setEditingSupplier(null);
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
      if (editingSupplier) {
        await updateSupplier(editingSupplier.id, data);
        toast.success('Supplier updated successfully');
      } else {
        await createSupplier(data);
        toast.success('Supplier created successfully');
      }
      setDialogOpen(false);
      loadSuppliers();
    } catch (error: any) {
      toast.error(error.message || 'Failed to save supplier');
    }
  };

  const handleDelete = async (supplierId: string) => {
    if (!confirm('Are you sure you want to delete this supplier?')) return;

    try {
      await deleteSupplier(supplierId);
      toast.success('Supplier deleted successfully');
      loadSuppliers();
    } catch (error: any) {
      toast.error(error.message || 'Failed to delete supplier');
    }
  };

  const filteredSuppliers = suppliers.filter((supplier) => {
    const query = searchTerm.trim().toLowerCase();
    return !query || [
      supplier.company_name,
      supplier.gst_number,
      supplier.contact_person,
      supplier.contact_phone,
      supplier.contact_email,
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
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Suppliers</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage supplier contacts and GST details in one place.</p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => handleOpenDialog()} className="h-10 self-start rounded-lg bg-amber-400 px-4 font-semibold text-slate-950 hover:bg-amber-300 sm:self-auto">
              <Plus className="h-4 w-4" />
              Add supplier
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{editingSupplier ? 'Edit Supplier' : 'Add New Supplier'}</DialogTitle>
              <DialogDescription>
                {editingSupplier ? 'Update supplier details' : 'Enter supplier details to add them to your list'}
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
                        category="supplier"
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
                    {editingSupplier ? 'Update' : 'Create'}
                  </Button>
                </div>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      <section aria-label="Supplier summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <DirectoryMetric
          title="Total suppliers"
          value={suppliers.length}
          detail="In your supplier directory"
          icon={<Truck className="h-5 w-5" />}
          color="teal"
        />
        <DirectoryMetric
          title="GST registered"
          value={suppliers.filter((supplier) => Boolean(supplier.gst_number)).length}
          detail="Suppliers with a GSTIN"
          icon={<BadgeCheck className="h-5 w-5" />}
          color="green"
        />
        <DirectoryMetric
          title="Contact details"
          value={suppliers.filter((supplier) => Boolean(supplier.contact_phone || supplier.contact_email)).length}
          detail="Suppliers with phone or email"
          icon={<ContactRound className="h-5 w-5" />}
          color="amber"
        />
      </section>

      <Card className="overflow-hidden">
        <CardHeader className="gap-4 border-b px-5 py-5 sm:px-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-lg">Supplier directory</CardTitle>
              <CardDescription className="mt-1">
                {filteredSuppliers.length} {filteredSuppliers.length === 1 ? 'supplier' : 'suppliers'} shown
              </CardDescription>
            </div>
            <div className="relative w-full sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search suppliers"
                placeholder="Search suppliers..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                className="h-10 rounded-lg bg-muted/40 pl-9"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-5">
          {suppliers.length === 0 ? (
            <div className="rounded-xl border border-dashed py-12 text-center">
              <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <Building2 className="h-6 w-6 text-muted-foreground" />
              </span>
              <p className="font-semibold">No suppliers added yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Add a supplier to keep their business details close at hand.</p>
              <Button onClick={() => handleOpenDialog()} className="mt-4 rounded-lg bg-amber-400 font-semibold text-slate-950 hover:bg-amber-300">
                <Plus className="h-4 w-4" /> Add your first supplier
              </Button>
            </div>
          ) : filteredSuppliers.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No suppliers match “{searchTerm}”. Try a different name, GSTIN, phone, or email.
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
                  {filteredSuppliers.map((supplier) => (
                    <TableRow key={supplier.id} className="transition-colors hover:bg-muted/30">
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-xs font-bold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                            {supplier.company_name.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-foreground">{supplier.company_name}</span>
                            <span className="mt-0.5 block max-w-[260px] truncate text-xs text-muted-foreground">{supplier.address || 'No address added'}</span>
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {supplier.gst_number ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <BadgeCheck className="h-3.5 w-3.5" />{supplier.gst_number}
                          </span>
                        ) : <span className="text-sm text-muted-foreground">Not added</span>}
                      </TableCell>
                      <TableCell className="text-sm">{supplier.contact_person || <span className="text-muted-foreground">Not added</span>}</TableCell>
                      <TableCell className="text-sm">
                        {supplier.contact_phone ? <span className="inline-flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-muted-foreground" />{supplier.contact_phone}</span> : <span className="text-muted-foreground">Not added</span>}
                      </TableCell>
                      <TableCell className="text-sm">
                        {supplier.contact_email ? <span className="inline-flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-muted-foreground" />{supplier.contact_email}</span> : <span className="text-muted-foreground">Not added</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleOpenDialog(supplier)} title="Edit supplier" aria-label={`Edit ${supplier.company_name}`}>
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => handleDelete(supplier.id)} title="Delete supplier" aria-label={`Delete ${supplier.company_name}`}>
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
