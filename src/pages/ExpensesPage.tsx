import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { useForm } from 'react-hook-form';
import { CalendarDays, CircleDollarSign, FileText, Loader2, Pencil, Plus, Search, Tag, Trash2, TrendingDown, WalletCards, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/supabase';
import type { Expense, ExpenseForm } from '@/types';
import { format } from 'date-fns';

const EXPENSE_CATEGORIES = [
  'Purchase Order',
  'Rent',
  'Utilities',
  'Salaries',
  'Transportation',
  'Office Supplies',
  'Marketing',
  'Insurance',
  'Maintenance',
  'Taxes',
  'Other',
];

const EXPENSE_CATEGORY_COLORS: Record<string, string> = {
  'Purchase Order': '#0f766e',
  Rent: '#0284c7',
  Utilities: '#7c3aed',
  Salaries: '#db2777',
  Transportation: '#ea580c',
  'Office Supplies': '#65a30d',
  Marketing: '#0891b2',
  Insurance: '#4f46e5',
  Maintenance: '#d97706',
  Taxes: '#e11d48',
  Other: '#64748b',
};

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(amount);

function getCategoryColor(category: string) {
  return EXPENSE_CATEGORY_COLORS[category] || '#64748b';
}

export default function ExpensesPage() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), 'yyyy-MM'));
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const { user } = useAuth();
  const navigate = useNavigate();

  const form = useForm<ExpenseForm>({
    defaultValues: {
      expense_name: '',
      category: '',
      amount: 0,
      expense_date: format(new Date(), 'yyyy-MM-dd'),
      description: '',
    },
  });

  useEffect(() => {
    if (!user) {
      navigate('/login');
      return;
    }
    fetchExpenses();
  }, [user, navigate]);

  const fetchExpenses = async () => {
    if (!user?.id) return;
    
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('expenses')
        .select('*')
        .eq('user_id', user.id)
        .order('expense_date', { ascending: false });

      if (error) throw error;
      setExpenses((data as Expense[]) || []);
    } catch (error: any) {
      console.error('Error fetching expenses:', error);
      toast.error('Failed to load expenses');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (data: ExpenseForm) => {
    if (!user) return;

    try {
      setSubmitting(true);

      if (editingExpense) {
        // Update existing expense
        const { error } = await supabase
          .from('expenses')
          // @ts-ignore - Supabase types not generated
          .update({
            expense_name: data.expense_name,
            category: data.category,
            amount: data.amount,
            expense_date: data.expense_date,
            description: data.description || null,
          })
          .eq('id', editingExpense.id)
          .eq('user_id', user.id);

        if (error) throw error;
        toast.success('Expense updated successfully');
      } else {
        // Create new expense
        const { error } = await supabase
          .from('expenses')
          // @ts-ignore - Supabase types not generated
          .insert([{
            user_id: user.id,
            expense_name: data.expense_name,
            category: data.category,
            amount: data.amount,
            expense_date: data.expense_date,
            description: data.description || null,
          }]);

        if (error) throw error;
        toast.success('Expense added successfully');
      }

      setDialogOpen(false);
      setEditingExpense(null);
      form.reset();
      fetchExpenses();
    } catch (error: any) {
      console.error('Error saving expense:', error);
      toast.error('Failed to save expense');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (expense: Expense) => {
    setEditingExpense(expense);
    form.reset({
      expense_name: expense.expense_name,
      category: expense.category,
      amount: expense.amount,
      expense_date: expense.expense_date,
      description: expense.description || '',
    });
    setDialogOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this expense?')) return;
    if (!user?.id) return;

    try {
      const { error } = await supabase
        .from('expenses')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id);

      if (error) throw error;
      toast.success('Expense deleted successfully');
      fetchExpenses();
    } catch (error: any) {
      console.error('Error deleting expense:', error);
      toast.error('Failed to delete expense');
    }
  };

  const handleDialogClose = () => {
    setDialogOpen(false);
    setEditingExpense(null);
    form.reset({
      expense_name: '',
      category: '',
      amount: 0,
      expense_date: format(new Date(), 'yyyy-MM-dd'),
      description: '',
    });
  };

  const monthOptions = useMemo(() => Array.from({ length: 12 }, (_, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - index);
    return { value: format(date, 'yyyy-MM'), label: format(date, 'MMMM yyyy') };
  }), []);

  const monthlyExpenses = useMemo(
    () => expenses
      .filter((expense) => selectedMonth === 'all' || expense.expense_date.slice(0, 7) === selectedMonth)
      .sort((first, second) => second.expense_date.localeCompare(first.expense_date)),
    [expenses, selectedMonth],
  );
  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>();
    monthlyExpenses.forEach((expense) => {
      totals.set(expense.category, (totals.get(expense.category) || 0) + Number(expense.amount));
    });
    return [...totals.entries()]
      .map(([category, amount]) => ({ category, amount }))
      .sort((first, second) => second.amount - first.amount);
  }, [monthlyExpenses]);
  const totalExpenses = monthlyExpenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
  const averageExpense = monthlyExpenses.length ? totalExpenses / monthlyExpenses.length : 0;
  const filteredExpenses = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return monthlyExpenses.filter((expense) => {
      if (selectedCategory !== 'all' && expense.category !== selectedCategory) return false;
      if (!query) return true;
      return expense.expense_name.toLowerCase().includes(query)
        || expense.category.toLowerCase().includes(query)
        || (expense.description || '').toLowerCase().includes(query);
    });
  }, [monthlyExpenses, searchQuery, selectedCategory]);
  const categoryDonut = useMemo(() => {
    if (totalExpenses <= 0) return 'conic-gradient(#e5e7eb 0% 100%)';
    let position = 0;
    const segments = categoryTotals.map(({ category, amount }) => {
      const start = position;
      position += (amount / totalExpenses) * 100;
      return `${getCategoryColor(category)} ${start}% ${position}%`;
    });
    return `conic-gradient(${segments.join(', ')})`;
  }, [categoryTotals, totalExpenses]);

  const monthLabel = selectedMonth === 'all'
    ? 'All time'
    : format(new Date(`${selectedMonth}-01T00:00:00`), 'MMMM yyyy');
  const topCategory = categoryTotals[0];

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1500px] space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-4 w-32 bg-muted" />
            <Skeleton className="h-9 w-48 bg-muted" />
            <Skeleton className="h-4 w-64 bg-muted" />
          </div>
          <Skeleton className="h-10 w-36 bg-muted" />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-64 bg-muted lg:col-span-2" />
          <Skeleton className="h-64 bg-muted" />
        </div>
        <div className="grid gap-4 xl:grid-cols-5">
          <Skeleton className="h-96 bg-muted xl:col-span-2" />
          <Skeleton className="h-96 bg-muted xl:col-span-3" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="mb-1 text-sm font-medium text-primary">Business spending</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Expense overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track spending patterns, categories and recent expenses.</p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => handleDialogClose()} className="w-full rounded-lg bg-amber-400 font-semibold text-slate-950 hover:bg-amber-300 sm:w-auto">
              <Plus className="mr-2 h-4 w-4" />
              Add Expense
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingExpense ? 'Edit Expense' : 'Add New Expense'}</DialogTitle>
              <DialogDescription>
                {editingExpense ? 'Update expense details' : 'Enter expense details to track your spending'}
              </DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="expense_name"
                  rules={{ required: 'Expense name is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Expense Name</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="e.g., Office Rent, Electricity Bill" disabled={submitting} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="category"
                  rules={{ required: 'Category is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Category</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value} disabled={submitting}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select category" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {EXPENSE_CATEGORIES.map((category) => (
                            <SelectItem key={category} value={category}>
                              {category}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="amount"
                  rules={{
                    required: 'Amount is required',
                    min: { value: 0.01, message: 'Amount must be greater than 0' },
                  }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Amount (₹)</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          disabled={submitting}
                          onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="expense_date"
                  rules={{ required: 'Date is required' }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Date</FormLabel>
                      <FormControl>
                        <Input {...field} type="date" disabled={submitting} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description (Optional)</FormLabel>
                      <FormControl>
                        <Textarea {...field} placeholder="Additional notes..." rows={3} disabled={submitting} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="flex gap-2 pt-4">
                  <Button type="button" variant="outline" onClick={handleDialogClose} disabled={submitting} className="flex-1">
                    Cancel
                  </Button>
                  <Button type="submit" disabled={submitting} className="flex-1">
                    {submitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>{editingExpense ? 'Update' : 'Add'} Expense</>
                    )}
                  </Button>
                </div>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      <section aria-label="Expense overview" className="grid gap-4 lg:grid-cols-3">
        <Card className="overflow-hidden border-0 bg-gradient-to-br from-emerald-500 to-emerald-700 text-white lg:col-span-2">
          <CardContent className="p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15">
                <CircleDollarSign className="h-6 w-6" />
              </span>
              <Select value={selectedMonth} onValueChange={setSelectedMonth}>
                <SelectTrigger className="w-[165px] border-white/30 bg-white/10 text-white hover:bg-white/15">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All time</SelectItem>
                  {monthOptions.map((month) => (
                    <SelectItem key={month.value} value={month.value}>{month.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="mt-8 text-sm font-medium text-white/80">
              {selectedMonth === 'all' ? 'Total expenses' : 'Total spending'}
            </p>
            <p className="mt-2 text-4xl font-semibold tracking-tight sm:text-5xl">{formatCurrency(totalExpenses)}</p>
            <p className="mt-2 text-sm text-white/75">
              {monthLabel} · {monthlyExpenses.length} expense{monthlyExpenses.length === 1 ? '' : 's'} recorded
            </p>
            <div className="mt-8 grid grid-cols-3 gap-3 border-t border-white/20 pt-5">
              <div>
                <p className="text-xs text-white/70">Transactions</p>
                <p className="mt-1 text-lg font-semibold">{monthlyExpenses.length}</p>
              </div>
              <div>
                <p className="text-xs text-white/70">Average expense</p>
                <p className="mt-1 text-lg font-semibold">{formatCurrency(averageExpense)}</p>
              </div>
              <div>
                <p className="text-xs text-white/70">Categories used</p>
                <p className="mt-1 text-lg font-semibold">{categoryTotals.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="overflow-hidden border-0 bg-lime-100 dark:bg-lime-950/40">
          <CardContent className="flex h-full flex-col justify-between p-6">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 rounded-full bg-lime-200 px-3 py-1 text-xs font-semibold text-lime-900 dark:bg-lime-900 dark:text-lime-100">
                <Tag className="h-3.5 w-3.5" /> SPENDING SNAPSHOT
              </span>
              <WalletCards className="h-5 w-5 text-lime-800 dark:text-lime-200" />
            </div>
            {topCategory ? (
              <>
                <div className="mt-8">
                  <p className="text-sm text-muted-foreground">Highest category · {monthLabel}</p>
                  <h2 className="mt-2 text-2xl font-semibold">{topCategory.category}</h2>
                  <p className="mt-2 text-3xl font-bold">{formatCurrency(topCategory.amount)}</p>
                </div>
                <div className="mt-6">
                  <div className="mb-2 flex justify-between text-xs text-muted-foreground">
                    <span>Share of spending</span>
                    <span>{totalExpenses > 0 ? Math.round((topCategory.amount / totalExpenses) * 100) : 0}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-lime-200 dark:bg-lime-900">
                    <div
                      className="h-full rounded-full bg-emerald-700 dark:bg-emerald-300"
                      style={{ width: `${totalExpenses > 0 ? (topCategory.amount / totalExpenses) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center">
                <p className="font-medium">No spending recorded</p>
                <p className="mt-1 text-sm text-muted-foreground">Choose another period or add an expense.</p>
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 xl:grid-cols-5">
        <Card className="overflow-hidden xl:col-span-2">
          <CardHeader className="border-b px-4 py-4 sm:px-6">
            <CardTitle className="text-lg">Spending breakdown</CardTitle>
            <CardDescription>Category-wise expenses for {monthLabel.toLowerCase()}.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 p-5">
            {categoryTotals.length === 0 ? (
              <div className="rounded-xl border border-dashed py-12 text-center">
                <CircleDollarSign className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
                <p className="text-sm font-medium">No category data for this period</p>
                <p className="mt-1 text-xs text-muted-foreground">Add an expense to see the breakdown.</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-center py-2">
                  <div
                    role="img"
                    aria-label={`Expense category breakdown for ${monthLabel}`}
                    className="relative h-40 w-40 rounded-full"
                    style={{ background: categoryDonut }}
                  >
                    <div className="absolute inset-5 flex flex-col items-center justify-center rounded-full bg-background text-center">
                      <span className="text-xs text-muted-foreground">Total spent</span>
                      <span className="mt-1 max-w-[105px] truncate text-sm font-bold">{formatCurrency(totalExpenses)}</span>
                    </div>
                  </div>
                </div>
                <div className="max-h-64 space-y-4 overflow-y-auto pr-1">
                  {categoryTotals.map(({ category, amount }) => {
                    const percentage = totalExpenses > 0 ? (amount / totalExpenses) * 100 : 0;
                    return (
                      <div key={category} className="space-y-2">
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: getCategoryColor(category) }} />
                            <span className="truncate font-medium">{category}</span>
                          </span>
                          <span className="whitespace-nowrap text-right text-muted-foreground">
                            {formatCurrency(amount)} <span className="ml-1 text-xs">({Math.round(percentage)}%)</span>
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${percentage}%`, backgroundColor: getCategoryColor(category) }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden xl:col-span-3">
          <CardHeader className="border-b px-4 py-4 sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <CardTitle className="text-lg">Transactions</CardTitle>
                <CardDescription className="mt-1">
                  {filteredExpenses.length} expense{filteredExpenses.length === 1 ? '' : 's'} · {monthLabel}
                </CardDescription>
              </div>
              <span className="flex h-10 w-10 items-center justify-center rounded-full border">
                <FileText className="h-4 w-4 text-muted-foreground" />
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-4 sm:p-5">
            <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_190px]">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Search expenses"
                  placeholder="Search expenses..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  className="pl-9"
                />
              </div>
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger aria-label="Filter expenses by category"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {EXPENSE_CATEGORIES.map((category) => (
                    <SelectItem key={category} value={category}>{category}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(searchQuery || selectedCategory !== 'all') && (
              <div className="mb-3 flex items-center justify-between text-xs text-muted-foreground">
                <span>Showing {filteredExpenses.length} of {monthlyExpenses.length} expenses</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                  }}
                >
                  <X className="mr-1 h-3.5 w-3.5" /> Clear
                </Button>
              </div>
            )}
            {filteredExpenses.length === 0 ? (
              <div className="rounded-xl border border-dashed py-12 text-center">
                <FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
                <p className="text-sm font-semibold">
                  {monthlyExpenses.length === 0 ? 'No expenses in this period' : 'No expenses match your search'}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {monthlyExpenses.length === 0 ? 'Add an expense to start tracking business spending.' : 'Try a different search or category.'}
                </p>
              </div>
            ) : (
              <div className="max-h-[480px] divide-y overflow-y-auto">
                {filteredExpenses.map((expense) => (
                  <div key={expense.id} className="flex items-center gap-3 py-3 first:pt-1 last:pb-1">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                      style={{ backgroundColor: `${getCategoryColor(expense.category)}18`, color: getCategoryColor(expense.category) }}
                    >
                      <CalendarDays className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{expense.expense_name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span>{expense.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{format(new Date(`${expense.expense_date}T00:00:00`), 'dd MMM yyyy')}</span>
                        {expense.description && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="max-w-[180px] truncate">{expense.description}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <p className="whitespace-nowrap text-sm font-semibold text-rose-600 dark:text-rose-400">
                      −{formatCurrency(Number(expense.amount))}
                    </p>
                    <div className="flex shrink-0 items-center">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleEdit(expense)}
                        aria-label={`Edit ${expense.expense_name}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(expense.id)}
                        aria-label={`Delete ${expense.expense_name}`}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
