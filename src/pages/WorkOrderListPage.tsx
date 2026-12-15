import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Activity,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  Clock3,
  Eye,
  FileText,
  Package,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { getWorkOrders, deleteWorkOrder, updateWorkOrder } from '@/db/workOrder';
import type { WorkOrder } from '@/types';

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const statusFilters = [
  { value: 'all', label: 'All orders' },
  { value: 'pending', label: 'Pending' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export default function WorkOrderListPage() {
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [filteredOrders, setFilteredOrders] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [setupOrder, setSetupOrder] = useState<WorkOrder | null>(null);
  const [setupCount, setSetupCount] = useState(0);
  const [setupCompleted, setSetupCompleted] = useState(0);
  const [setupSaving, setSetupSaving] = useState(false);
  const navigate = useNavigate();

  const loadWorkOrders = async () => {
    setLoading(true);
    try {
      const orders = await getWorkOrders();
      setWorkOrders(orders);
      setFilteredOrders(orders);
    } catch (error: any) {
      console.error('Failed to load work orders:', error);
      toast.error(error.message || 'Failed to load work orders');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWorkOrders();
  }, []);

  useEffect(() => {
    let filtered = workOrders;

    // Filter by search term
    if (searchTerm) {
      filtered = filtered.filter(
        (order) =>
          order.work_order_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
          order.company_name.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    // Filter by status
    if (statusFilter !== 'all') {
      filtered = filtered.filter((order) => order.status === statusFilter);
    }

    setFilteredOrders(filtered);
  }, [searchTerm, statusFilter, workOrders]);

  const handleDelete = async (id: string, orderNumber: string) => {
    if (!confirm(`Are you sure you want to delete work order ${orderNumber}?`)) {
      return;
    }

    const success = await deleteWorkOrder(id);
    if (success) {
      toast.success('Work order deleted successfully');
      loadWorkOrders();
    } else {
      toast.error('Failed to delete work order');
    }
  };

  const openSetup = (order: WorkOrder) => {
    setSetupOrder(order);
    setSetupCount(order.setup_count || 0);
    setSetupCompleted(order.setup_completed || 0);
  };

  const handleSetupSave = async () => {
    if (!setupOrder) return;
    if (setupCount < 0 || setupCompleted < 0 || setupCompleted > setupCount) {
      toast.error('Completed setups cannot be greater than required setups');
      return;
    }
    setSetupSaving(true);
    try {
      await updateWorkOrder(setupOrder.id, { setup_count: setupCount, setup_completed: setupCompleted });
      toast.success('Work order setup updated');
      setSetupOrder(null);
      await loadWorkOrders();
    } catch (error: any) {
      toast.error(error.message || 'Failed to update setup');
    } finally {
      setSetupSaving(false);
    }
  };

  const getStatusStyle = (status: string) => {
    const styles: Record<string, string> = {
      pending: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900',
      in_progress: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900',
      completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900',
      cancelled: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900',
    };

    return (
      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize ring-1 ring-inset ${styles[status] || styles.pending}`}>
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
        {status.replace('_', ' ')}
      </span>
    );
  };

  const activeOrders = workOrders
    .filter((order) => order.status === 'pending' || order.status === 'in_progress')
    .slice(0, 3);
  const busiestCompanies = Array.from(
    workOrders.reduce((companies, order) => {
      const current = companies.get(order.company_name) || { count: 0, value: 0 };
      companies.set(order.company_name, {
        count: current.count + 1,
        value: current.value + Number(order.total_value || 0),
      });
      return companies;
    }, new Map<string, { count: number; value: number }>())
  )
    .sort(([, first], [, second]) => second.count - first.count)
  .slice(0, 3);
  const totalOrderValue = workOrders.reduce((sum, order) => sum + Number(order.total_value || 0), 0);

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-6 pb-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="mb-1 text-sm font-medium text-primary">Operations / Work orders</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Work Orders</h1>
          <p className="mt-1 text-sm text-muted-foreground">Keep every job moving, from order to completion.</p>
        </div>
        <Button
          onClick={() => navigate('/work-orders/create')}
          className="h-10 self-start rounded-lg bg-amber-400 px-4 font-semibold text-slate-950 shadow-sm hover:bg-amber-300 sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          New work order
        </Button>
      </div>

      <section aria-label="Work order summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="overflow-hidden border-0 bg-teal-800 text-white shadow-sm">
          <CardContent className="flex items-start justify-between p-5">
            <div>
              <p className="text-sm font-medium text-teal-100">Total work orders</p>
              <p className="mt-3 text-3xl font-bold">{workOrders.length}</p>
              <p className="mt-1 text-xs text-teal-100">Across all statuses</p>
            </div>
            <span className="rounded-lg bg-white/15 p-2.5"><BriefcaseBusiness className="h-5 w-5" /></span>
          </CardContent>
        </Card>
        <MetricCard
          title="In progress"
          value={workOrders.filter((order) => order.status === 'in_progress').length}
          detail="Jobs currently underway"
          icon={<Activity className="h-5 w-5" />}
          color="amber"
        />
        <MetricCard
          title="Pending"
          value={workOrders.filter((order) => order.status === 'pending').length}
          detail="Waiting to get started"
          icon={<Clock3 className="h-5 w-5" />}
          color="blue"
        />
        <MetricCard
          title="Completed"
          value={workOrders.filter((order) => order.status === 'completed').length}
          detail={`Total value ${currencyFormatter.format(totalOrderValue)}`}
          icon={<Check className="h-5 w-5" />}
          color="green"
        />
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Card className="overflow-hidden xl:col-span-2">
          <CardHeader className="gap-4 border-b px-5 py-5 sm:px-6">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-lg">Work order list</CardTitle>
                <CardDescription className="mt-1">
                  {filteredOrders.length} {filteredOrders.length === 1 ? 'order' : 'orders'} shown
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" onClick={() => navigate('/work-orders/create')} className="self-start text-primary sm:self-auto">
                Create order <ArrowUpRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search work orders"
                placeholder="Search by order number or company..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                className="h-10 rounded-lg bg-muted/40 pl-9"
              />
            </div>
            <div className="flex flex-wrap gap-2" aria-label="Filter work orders by status">
              {statusFilters.map((filter) => (
                <Button
                  key={filter.value}
                  type="button"
                  size="sm"
                  variant={statusFilter === filter.value ? 'default' : 'outline'}
                  onClick={() => setStatusFilter(filter.value)}
                  className={`h-8 rounded-full px-3 text-xs ${statusFilter === filter.value ? 'bg-teal-800 text-white hover:bg-teal-700' : ''}`}
                >
                  {filter.label}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="space-y-4 p-6 text-sm text-muted-foreground">Loading work orders...</div>
            ) : filteredOrders.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                  <FileText className="h-6 w-6 text-muted-foreground" />
                </span>
                <p className="font-semibold">{searchTerm || statusFilter !== 'all' ? 'No matching work orders' : 'No work orders yet'}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {searchTerm || statusFilter !== 'all' ? 'Try another search or status filter.' : 'Create your first order to start tracking production.'}
                </p>
                {!searchTerm && statusFilter === 'all' && (
                  <Button onClick={() => navigate('/work-orders/create')} className="mt-4 rounded-lg bg-amber-400 font-semibold text-slate-950 hover:bg-amber-300">
                    <Plus className="h-4 w-4" /> Create work order
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-2 p-3 sm:p-4 xl:max-h-[calc(100vh-18rem)] xl:overflow-y-auto xl:overscroll-contain">
                {filteredOrders.map((order) => {
                  const items = order.items || [];
                  const orderedQuantity = items.length
                    ? items.reduce((sum, item) => sum + Number(item.quantity_ordered || 0), 0)
                    : Number(order.quantity_ordered || 0);
                  const completedQuantity = items.length
                    ? items.reduce((sum, item) => sum + Number(item.quantity_completed || 0), 0)
                    : order.status === 'completed' ? orderedQuantity : 0;
                  const progress = orderedQuantity > 0
                    ? Math.min(100, Math.round((completedQuantity / orderedQuantity) * 100))
                    : 0;
                  const itemSummary = items.length
                    ? items.slice(0, 2).map((item) => item.item_name).join(', ')
                    : order.job_name || 'Custom job';
                  const initials = order.company_name.slice(0, 2).toUpperCase();

                  return (
                    <article
                      key={order.id}
                      className="group rounded-xl border border-border/80 bg-card px-4 py-3 shadow-sm transition-all hover:border-teal-700/30 hover:shadow-md sm:px-5"
                    >
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-xs font-bold text-teal-800 ring-1 ring-inset ring-teal-700/10 dark:bg-teal-950 dark:text-teal-200 dark:ring-teal-300/10">
                            {initials}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                className="rounded-sm font-semibold tracking-tight hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => navigate(`/work-orders/${order.id}`)}
                              >
                                {order.work_order_number}
                              </button>
                              {getStatusStyle(order.status)}
                            </div>
                            <p className="mt-1 truncate text-sm font-semibold text-foreground">{order.company_name}</p>
                            <p className="mt-1 truncate text-xs text-muted-foreground">
                              <Package className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
                              {itemSummary}{items.length > 2 ? ` +${items.length - 2} more` : ''}
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              <span className="inline-flex items-center rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground">
                                {orderedQuantity.toLocaleString()} units
                              </span>
                              {order.setup_count > 0 && (
                                <span className="inline-flex items-center rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground">
                                  {order.setup_completed || 0}/{order.setup_count} setups
                                </span>
                              )}
                              {order.completion_date && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground">
                                  <CalendarDays className="h-3 w-3" />
                                  Due {new Date(`${order.completion_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-4 sm:justify-end">
                          <div className="text-left sm:text-right">
                            <p className="font-bold tracking-tight">{currencyFormatter.format(Number(order.total_value || 0))}</p>
                            <p className="mt-1 text-[11px] text-muted-foreground">Order value</p>
                          </div>
                          <div className="flex shrink-0 items-center rounded-lg border bg-background p-0.5">
                            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md hover:bg-teal-50 hover:text-teal-800 dark:hover:bg-teal-950/60 dark:hover:text-teal-200" onClick={() => navigate(`/work-orders/${order.id}`)} title="View work order" aria-label={`View ${order.work_order_number}`}>
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md hover:bg-teal-50 hover:text-teal-800 dark:hover:bg-teal-950/60 dark:hover:text-teal-200" onClick={() => navigate(`/work-orders/${order.id}/edit`)} title="Edit work order" aria-label={`Edit ${order.work_order_number}`}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md hover:bg-teal-50 hover:text-teal-800 dark:hover:bg-teal-950/60 dark:hover:text-teal-200" onClick={() => openSetup(order)} title="Update setup" aria-label={`Update setup for ${order.work_order_number}`}>
                              <Settings2 className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md text-muted-foreground hover:bg-rose-50 hover:text-destructive dark:hover:bg-rose-950/40" onClick={() => handleDelete(order.id, order.work_order_number)} title="Delete work order" aria-label={`Delete ${order.work_order_number}`}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      </div>
                      {(items.length > 0 || order.status === 'completed') && (
                        <div className="mt-3 border-t pt-2.5 sm:ml-[52px]">
                          <div className="mb-1.5 flex justify-between text-[11px] text-muted-foreground">
                            <span>{completedQuantity} of {orderedQuantity} units completed</span>
                            <span>{progress}%</span>
                          </div>
                          <div
                            className="h-2 overflow-hidden rounded-full bg-muted"
                            role="progressbar"
                            aria-label={`Work progress for ${order.work_order_number}`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={progress}
                          >
                            <div className="h-full rounded-full bg-teal-600 transition-all" style={{ width: `${progress}%` }} />
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <aside className="space-y-4 xl:self-start">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 px-5 pb-3 pt-5">
              <div>
                <CardTitle className="text-base">Active queue</CardTitle>
                <CardDescription className="mt-1">Orders that still need attention</CardDescription>
              </div>
              <span className="rounded-lg bg-amber-50 p-2 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                <Clock3 className="h-4 w-4" />
              </span>
            </CardHeader>
            <CardContent className="px-5 pb-4">
              {activeOrders.length === 0 ? (
                <div className="rounded-lg bg-muted/50 px-3 py-5 text-center text-sm text-muted-foreground">
                  All caught up. No active orders.
                </div>
              ) : (
                <div className="divide-y">
                  {activeOrders.map((order) => (
                    <button
                      type="button"
                      key={order.id}
                      onClick={() => navigate(`/work-orders/${order.id}`)}
                      className="flex w-full items-center justify-between gap-3 py-3 text-left first:pt-1 last:pb-1"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{order.company_name}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">{order.work_order_number}</span>
                      </span>
                      {getStatusStyle(order.status)}
                    </button>
                  ))}
                </div>
              )}
              {workOrders.filter((order) => order.status === 'pending' || order.status === 'in_progress').length > 3 && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setSearchTerm('');
                  }}
                  className="mt-3 flex w-full items-center justify-center gap-1 border-t pt-3 text-xs font-semibold text-primary hover:underline"
                >
                  Browse all work orders <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 px-5 pb-3 pt-5">
              <div>
                <CardTitle className="text-base">Most active companies</CardTitle>
                <CardDescription className="mt-1">By number of work orders</CardDescription>
              </div>
              <span className="rounded-lg bg-teal-50 p-2 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
                <Package className="h-4 w-4" />
              </span>
            </CardHeader>
            <CardContent className="px-5 pb-5">
              {busiestCompanies.length === 0 ? (
                <p className="rounded-lg bg-muted/50 px-3 py-5 text-center text-sm text-muted-foreground">
                  Company activity will appear here once orders are added.
                </p>
              ) : (
                <div className="space-y-4">
                  {busiestCompanies.map(([company, summary], index) => (
                    <button
                      type="button"
                      key={company}
                      onClick={() => {
                        setSearchTerm(company);
                        setStatusFilter('all');
                      }}
                      className="flex w-full items-center gap-3 text-left"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-bold text-foreground">
                        {company.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{company}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {summary.count} {summary.count === 1 ? 'order' : 'orders'} · {currencyFormatter.format(summary.value)}
                        </span>
                      </span>
                      <span className="text-xs font-semibold text-muted-foreground">0{index + 1}</span>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="flex items-start gap-3 rounded-xl border border-teal-200 bg-teal-50/80 p-4 text-teal-950 dark:border-teal-900 dark:bg-teal-950/30 dark:text-teal-100">
            <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="text-sm font-semibold">Production tip</p>
              <p className="mt-1 text-xs leading-relaxed text-teal-800 dark:text-teal-200">
                Update setup progress as jobs move forward to keep your work order dashboard accurate.
              </p>
            </div>
          </div>
        </aside>
      </div>

      <Dialog open={!!setupOrder} onOpenChange={(open) => !open && setSetupOrder(null)}>
        <DialogContent className="w-[95vw] max-w-md">
          <DialogHeader>
            <DialogTitle>Job Setup</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {setupOrder?.work_order_number} - {setupOrder?.job_name || 'Job'}
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="setup-count" className="text-sm font-medium">Required Setups</label>
                <Input id="setup-count" type="number" min="0" value={setupCount} onChange={(event) => setSetupCount(Number(event.target.value) || 0)} />
              </div>
              <div className="space-y-2">
                <label htmlFor="setup-completed" className="text-sm font-medium">Completed Setups</label>
                <Input id="setup-completed" type="number" min="0" max={setupCount} value={setupCompleted} onChange={(event) => setSetupCompleted(Number(event.target.value) || 0)} />
              </div>
            </div>
            <Button onClick={handleSetupSave} disabled={setupSaving} className="w-full">
              {setupSaving ? 'Saving...' : 'Save Setup'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

    </div>
  );
}

function MetricCard({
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
  color: 'amber' | 'blue' | 'green';
}) {
  const colorStyles = {
    amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    blue: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
    green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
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
