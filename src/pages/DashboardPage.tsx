import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Clock3,
  FileText,
  Plus,
  RefreshCw,
  ShoppingCart,
  TriangleAlert,
  Users,
  Wallet,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { getDashboardStats, getMyCompany, getRecentBills, getRecentPurchaseOrders, getReportData } from '@/db/api';
import type { Bill, DashboardStats, PurchaseOrder, ReportData } from '@/types';

type DashboardActivity = {
  id: string;
  number: string;
  date: string;
  party: string;
  kind: 'Bill' | 'Purchase order';
  status: 'paid' | 'pending';
  amount: number;
  href: string;
};

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function toDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recentBills, setRecentBills] = useState<Bill[]>([]);
  const [recentPOs, setRecentPOs] = useState<PurchaseOrder[]>([]);
  const [reportData, setReportData] = useState<ReportData[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasCompany, setHasCompany] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const { profile } = useAuth();
  const navigate = useNavigate();

  const loadDashboard = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const company = await getMyCompany();
      if (!company) {
        navigate('/company-setup');
        return;
      }

      setHasCompany(true);
      setCompanyName(company.company_name);

      const today = new Date();
      const rangeStart = new Date(today.getFullYear(), today.getMonth() - 5, 1);
      const [statsData, billsData, posData, monthlyReport] = await Promise.all([
        getDashboardStats(),
        getRecentBills(5),
        getRecentPurchaseOrders(5),
        getReportData(toDateString(rangeStart), toDateString(today)),
      ]);

      setStats(statsData);
      setRecentBills(billsData);
      setRecentPOs(posData);
      setReportData(monthlyReport);
    } catch (error) {
      console.error('Failed to load dashboard:', error);
      toast.error('Dashboard data could not be loaded. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [navigate]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const monthlyData = useMemo(() => {
    const reportsByMonth = new Map(reportData.map((item) => [item.period, item]));
    const today = new Date();

    return Array.from({ length: 6 }, (_, index) => {
      const monthDate = new Date(today.getFullYear(), today.getMonth() - 5 + index, 1);
      const period = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;
      const report = reportsByMonth.get(period);

      return {
        month: monthDate.toLocaleDateString('en-IN', { month: 'short' }),
        sales: report?.total_sales ?? 0,
      };
    });
  }, [reportData]);

  const businessMix = useMemo(() => [
    { name: 'Sales', value: reportData.reduce((sum, item) => sum + item.total_sales, 0), color: '#f97316' },
    { name: 'Purchases', value: reportData.reduce((sum, item) => sum + item.total_purchases, 0), color: '#3b82f6' },
    { name: 'Expenses', value: reportData.reduce((sum, item) => sum + item.total_expenses, 0), color: '#a855f7' },
  ], [reportData]);

  const activities = useMemo<DashboardActivity[]>(() => [
    ...recentBills.map((bill) => ({
      id: bill.id,
      number: bill.bill_no,
      date: bill.bill_date,
      party: bill.customer_name,
      kind: 'Bill' as const,
      status: bill.payment_status === 'paid' ? 'paid' as const : 'pending' as const,
      amount: Number(bill.grand_total),
      href: `/bills/${bill.id}`,
    })),
    ...recentPOs.map((order) => ({
      id: order.id,
      number: order.po_no,
      date: order.po_date,
      party: order.supplier_name,
      kind: 'Purchase order' as const,
      status: order.payment_status === 'paid' ? 'paid' as const : 'pending' as const,
      amount: Number(order.grand_total),
      href: `/purchase-orders/${order.id}`,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6), [recentBills, recentPOs]);

  if (loading) {
    return (
      <div className="mx-auto w-full min-w-0 max-w-[1500px] space-y-6 overflow-x-clip">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((item) => <Skeleton key={item} className="h-32 rounded-xl" />)}
        </div>
        <div className="grid gap-5 xl:grid-cols-3">
          <Skeleton className="h-80 rounded-xl xl:col-span-2" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      </div>
    );
  }

  if (!hasCompany) return null;

  const totalMix = businessMix.reduce((sum, item) => sum + item.value, 0);
  const greetingName = profile?.username || companyName || 'there';

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1500px] space-y-6 overflow-x-clip">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="mb-1 text-sm font-medium text-primary">Business overview</p>
          <h1 className="break-words text-2xl font-bold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">Welcome back, {greetingName}</h1>
          <p className="mt-1 break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">
            Here&apos;s what&apos;s happening at {companyName} today.
          </p>
        </div>
        <Button variant="outline" onClick={() => void loadDashboard(true)} disabled={refreshing} className="self-start sm:self-auto">
          <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Refreshing…' : 'Refresh data'}
        </Button>
      </div>

      <section aria-label="Business highlights" className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="Total bills"
          value={stats?.total_bills ?? 0}
          detail="All-time invoices created"
          icon={<FileText className="h-5 w-5" />}
          color="orange"
        />
        <MetricCard
          title="Purchase orders"
          value={stats?.total_purchase_orders ?? 0}
          detail="All-time orders recorded"
          icon={<ShoppingCart className="h-5 w-5" />}
          color="blue"
        />
        <MetricCard
          title="Stock items"
          value={stats?.total_stock_items ?? 0}
          detail="Items in your inventory"
          icon={<Boxes className="h-5 w-5" />}
          color="green"
        />
        <MetricCard
          title="Low stock alerts"
          value={stats?.low_stock_items ?? 0}
          detail={(stats?.low_stock_items ?? 0) > 0 ? 'Items may need restocking' : 'Stock levels look good'}
          icon={<TriangleAlert className="h-5 w-5" />}
          color={(stats?.low_stock_items ?? 0) > 0 ? 'red' : 'green'}
          emphasized={(stats?.low_stock_items ?? 0) > 0}
        />
      </section>

      <section className="grid min-w-0 gap-5 xl:grid-cols-3">
        <Card className="min-w-0 overflow-hidden border-border/70 shadow-sm xl:col-span-2">
          <CardHeader className="flex flex-col gap-2 pb-2 sm:flex-row sm:items-start sm:justify-between sm:space-y-0">
            <div className="min-w-0">
            <CardTitle className="text-base">Sales trend</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">Monthly sales over the last 6 months</p>
            </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-orange-500" />
            Sales
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="h-[270px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlyData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#f97316" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#f97316" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="purchasesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.16} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={62}
                    tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                    tickFormatter={(value: number) => value >= 100000 ? `₹${(value / 100000).toFixed(1)}L` : value >= 1000 ? `₹${Math.round(value / 1000)}k` : currency.format(value)}
                  />
                  <Tooltip
                    formatter={(value: number) => [currency.format(value), 'Sales']}
                    contentStyle={{ borderRadius: 12, border: '1px solid hsl(var(--border))', background: 'hsl(var(--card))' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="sales"
                    stroke="#f97316"
                    strokeWidth={2.5}
                    fill="url(#salesFill)"
                    activeDot={{ r: 5, strokeWidth: 0 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 border-border/70 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Business mix</CardTitle>
            <p className="text-sm text-muted-foreground">Sales, purchases &amp; expenses · 6 months</p>
          </CardHeader>
          <CardContent>
            <div className="relative mx-auto h-[205px] max-w-[260px]">
              {totalMix > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={businessMix} dataKey="value" nameKey="name" innerRadius={62} outerRadius={88} paddingAngle={4} stroke="none">
                      {businessMix.map((item) => <Cell key={item.name} fill={item.color} />)}
                    </Pie>
                    <Tooltip formatter={(value: number) => currency.format(value)} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center rounded-full border border-dashed text-sm text-muted-foreground">
                  No activity in this period
                </div>
              )}
              {totalMix > 0 && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xs text-muted-foreground">Total volume</span>
                  <strong className="mt-1 text-lg">{currency.format(totalMix)}</strong>
                </div>
              )}
            </div>
            <div className="mt-3 space-y-3">
              {businessMix.map((item) => (
                <div key={item.name} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                    {item.name}
                  </span>
                  <span className="font-medium">{currency.format(item.value)}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="grid min-w-0 gap-5 xl:grid-cols-3">
        <Card className="min-w-0 border-border/70 shadow-sm xl:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="text-base">Recent activity</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">Your latest bills and purchase orders</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/bills')}>
              View bills <ArrowUpRight className="ml-1 h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            {activities.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-10 text-center">
                <Activity className="mb-3 h-8 w-8 text-muted-foreground/60" />
                <p className="font-medium">No activity yet</p>
                <p className="mt-1 text-sm text-muted-foreground">Create a bill or purchase order to get started.</p>
              </div>
            ) : (
              <div className="min-w-0 overflow-x-auto overscroll-x-contain">
                <table className="w-full min-w-[620px] text-left text-sm">
                  <thead>
                    <tr className="border-b text-xs text-muted-foreground">
                      <th className="pb-3 font-medium">Document</th>
                      <th className="pb-3 font-medium">Party</th>
                      <th className="pb-3 font-medium">Date</th>
                      <th className="pb-3 font-medium">Status</th>
                      <th className="pb-3 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activities.map((item) => (
                      <tr
                        key={`${item.kind}-${item.id}`}
                        className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                        onClick={() => navigate(item.href)}
                      >
                        <td className="py-3.5">
                          <span className="block font-medium">{item.number}</span>
                          <span className="text-xs text-muted-foreground">{item.kind}</span>
                        </td>
                        <td className="max-w-[180px] truncate py-3.5">{item.party}</td>
                        <td className="whitespace-nowrap py-3.5 text-muted-foreground">{formatDate(item.date)}</td>
                        <td className="py-3.5">
                          <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                            item.status === 'paid'
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                              : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                          }`}>
                            {item.status === 'paid' ? 'Paid' : 'Pending'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap py-3.5 text-right font-medium">{currency.format(item.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 border-border/70 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Quick actions</CardTitle>
            <p className="text-sm text-muted-foreground">Jump into your day-to-day work</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <QuickAction icon={<Plus className="h-4 w-4" />} title="Create a bill" description="Make a new customer invoice" onClick={() => navigate('/bills/create')} />
            <QuickAction icon={<ShoppingCart className="h-4 w-4" />} title="New purchase order" description="Record an order from a supplier" onClick={() => navigate('/purchase-orders/create')} />
            <QuickAction icon={<Users className="h-4 w-4" />} title="Manage customers" description="View and update your customers" onClick={() => navigate('/customers')} />
            <QuickAction icon={<BarChart3 className="h-4 w-4" />} title="Open reports" description="Explore your business performance" onClick={() => navigate('/reports')} />
            {(stats?.low_stock_items ?? 0) > 0 && (
              <Button variant="outline" className="mt-2 w-full justify-start border-amber-500/30 text-amber-700 hover:bg-amber-500/10 dark:text-amber-400" onClick={() => navigate('/stock')}>
                <Clock3 className="mr-3 h-4 w-4" />
                <span>Review low stock items</span>
                <span className="ml-auto rounded-full bg-amber-500/10 px-2 py-0.5 text-xs">{stats?.low_stock_items}</span>
              </Button>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/60 p-3">
              <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                <Wallet className="h-4 w-4" />
                Six-month sales
              </div>
              <div className="shrink-0 text-sm font-semibold">
                {currency.format(monthlyData.reduce((sum, item) => sum + item.sales, 0))}
              </div>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

function MetricCard({
  title,
  value,
  detail,
  icon,
  color,
  emphasized = false,
}: {
  title: string;
  value: number;
  detail: string;
  icon: ReactNode;
  color: 'orange' | 'blue' | 'green' | 'red';
  emphasized?: boolean;
}) {
  const colors = {
    orange: 'bg-orange-500/10 text-orange-600 dark:text-orange-400',
    blue: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
    green: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    red: 'bg-red-500/10 text-red-600 dark:text-red-400',
  };

  return (
    <Card className={`min-w-0 border-border/70 shadow-sm ${emphasized ? 'border-amber-500/40' : ''}`}>
    <CardContent className="flex items-start justify-between gap-3 p-4 sm:p-5">
      <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
        <p className="mt-2 break-words text-3xl font-bold tracking-tight">{value.toLocaleString('en-IN')}</p>
        <p className="mt-1.5 break-words text-xs text-muted-foreground">{detail}</p>
        </div>
        <div className={`rounded-xl p-2.5 ${colors[color]}`}>{icon}</div>
      </CardContent>
    </Card>
  );
}

function QuickAction({
  icon,
  title,
  description,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant="outline"
      className="h-auto w-full justify-start gap-3 p-3 text-left"
      onClick={onClick}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className="mt-0.5 block truncate text-xs font-normal text-muted-foreground">{description}</span>
      </span>
      <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Button>
  );
}
