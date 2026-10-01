import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { ArrowLeft, Download, Users, Eye, Activity, IndianRupee, ShoppingBag, TrendingUp, TrendingDown, Clock, UserX, Radio, RefreshCw } from 'lucide-react';
import Navbar from '../components/Navbar';
import api from '../utils/api';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

const RANGES = [
  { days: 1, label: 'Today' },
  { days: 7, label: '7 Days' },
  { days: 30, label: '30 Days' },
  { days: 90, label: '90 Days' },
];

const TABS = [
  { key: 'users', label: 'User Activity' },
  { key: 'products', label: 'Products' },
  { key: 'sales', label: 'Sales Performance' },
  { key: 'inactive', label: 'Inactive Distributors' },
];

const fmtMoney = (n) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;

const timeAgo = (iso) => {
  if (!iso) return 'Never';
  const secs = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (secs < 60) return 'Just now';
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} hr ago`;
  return `${Math.floor(secs / 86400)} days ago`;
};

const Card = ({ children, className = '' }) => (
  <div className={`bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-100 dark:border-neutral-800 shadow-sm ${className}`}>{children}</div>
);

const Stat = ({ icon: Icon, label, value, sub, growth }) => (
  <Card className="p-5">
    <div className="flex items-start justify-between mb-3">
      <div className="w-10 h-10 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center">
        <Icon className="w-5 h-5 text-neutral-700 dark:text-neutral-200" />
      </div>
      {growth !== undefined && growth !== null && (
        <span className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${growth >= 0 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400' : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'}`}>
          {growth >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
          {growth >= 0 ? '+' : ''}{growth}%
        </span>
      )}
    </div>
    <div className="text-2xl font-black text-neutral-900 dark:text-white tabular-nums">{value}</div>
    <div className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mt-1">{label}</div>
    {sub && <div className="text-xs text-neutral-500 mt-1">{sub}</div>}
  </Card>
);

const Table = ({ columns, rows, empty = 'No data for this period' }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-neutral-100 dark:border-neutral-800">
          {columns.map((c) => (
            <th key={c.key} className={`py-3 px-3 text-[10px] font-black uppercase tracking-widest text-neutral-400 whitespace-nowrap ${c.align === 'right' ? 'text-right' : 'text-left'}`}>{c.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr><td colSpan={columns.length} className="py-10 text-center text-neutral-400 font-bold">{empty}</td></tr>
        ) : rows.map((r, i) => (
          <tr key={r.id || r.product_id || r.salesperson || i} className="border-b border-neutral-50 dark:border-neutral-800/50 hover:bg-neutral-50 dark:hover:bg-neutral-800/30">
            {columns.map((c) => (
              <td key={c.key} className={`py-3 px-3 text-neutral-800 dark:text-neutral-200 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>
                {c.render ? c.render(r) : (r[c.key] ?? '—')}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const Section = ({ title, subtitle, children, action }) => (
  <Card className="p-6">
    <div className="flex items-start justify-between gap-4 mb-4">
      <div>
        <h3 className="text-lg font-black text-neutral-900 dark:text-white">{title}</h3>
        {subtitle && <p className="text-xs text-neutral-500 font-medium mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
    {children}
  </Card>
);

const RoleBadge = ({ role }) => (
  <span className="px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-[10px] font-black uppercase tracking-wide text-neutral-600 dark:text-neutral-300">
    {(role || '').replace('_', ' ')}
  </span>
);

const tooltipStyle = { backgroundColor: '#111', color: '#fff', borderRadius: 12, border: 'none', fontSize: 12 };

const ReportsDashboard = () => {
  const navigate = useNavigate();
  const [report, setReport] = useState(null);
  const [online, setOnline] = useState([]);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(30);
  const [custom, setCustom] = useState({ start: '', end: '' });
  const [tab, setTab] = useState('users');

  const params = useCallback(() => (
    custom.start && custom.end ? { start: custom.start, end: custom.end } : { days }
  ), [days, custom]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/admin/reports/activity', { params: params() });
      setReport(res.data);
      setOnline(res.data.online_users);
    } catch (err) {
      toast.error('Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => { load(); }, [days]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the "online now" list live without reloading the whole report.
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const res = await api.get('/admin/reports/online');
        setOnline(res.data);
      } catch { /* keep last list */ }
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const exportExcel = async () => {
    try {
      const res = await api.get('/admin/reports/activity/excel', { params: params(), responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `activity_report_${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error('Export failed');
    }
  };

  const s = report?.user_summary;
  const p = report?.performance;

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-black font-['Outfit']">
      <Navbar />
      <div className="max-w-[1440px] mx-auto px-4 md:px-10 py-8 mt-20">
        <Button variant="ghost" onClick={() => navigate('/admin')} className="-ml-4 mb-2 text-neutral-500 font-bold">
          <ArrowLeft className="w-4 h-4 mr-2" /> Back to Dashboard
        </Button>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-6">
          <div>
            <span className="text-red-600 font-black uppercase tracking-[0.3em] text-[10px] block mb-1">Admin Portal</span>
            <h1 className="text-3xl md:text-4xl font-black uppercase tracking-tighter text-neutral-900 dark:text-white">Reports</h1>
            <p className="text-sm text-neutral-500 mt-1">User activity, product interest and business performance.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {RANGES.map((r) => (
              <button
                key={r.days}
                onClick={() => { setCustom({ start: '', end: '' }); setDays(r.days); }}
                className={`h-9 px-4 rounded-xl text-xs font-black transition-all ${!custom.start && days === r.days ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900' : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-800'}`}
              >{r.label}</button>
            ))}
            <Input type="date" value={custom.start} onChange={(e) => setCustom((c) => ({ ...c, start: e.target.value }))} className="h-9 w-36 rounded-xl text-xs" />
            <Input type="date" value={custom.end} onChange={(e) => setCustom((c) => ({ ...c, end: e.target.value }))} className="h-9 w-36 rounded-xl text-xs" />
            <Button onClick={load} disabled={!!custom.start !== !!custom.end} className="h-9 rounded-xl text-xs font-black">
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> Apply
            </Button>
            <Button onClick={exportExcel} variant="outline" className="h-9 rounded-xl text-xs font-black">
              <Download className="w-3.5 h-3.5 mr-1.5" /> Excel
            </Button>
          </div>
        </div>

        {!report ? (
          <div className="flex justify-center py-32">
            <div className="w-10 h-10 border-4 border-neutral-200 border-t-red-600 rounded-full animate-spin" />
          </div>
        ) : (
          <div className="space-y-6">
            {/* KPI row */}
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
              <Stat icon={Radio} label="Online now" value={online.length} sub={`Active in last ${report.online_window_minutes} min`} />
              <Stat icon={Users} label="Active users" value={s.active_7d} sub={`${s.active_24h} today · ${s.active_30d} in 30 days`} />
              <Stat icon={Activity} label="Distributor engagement" value={`${s.distributor_engagement_rate}%`} sub={`${s.active_distributors_in_period} of ${s.total_distributors} active`} />
              <Stat icon={Eye} label="Product views" value={s.product_views_in_period.toLocaleString('en-IN')} sub={`${s.logins_in_period} logins`} />
              <Stat icon={IndianRupee} label="Revenue" value={fmtMoney(p.revenue)} growth={p.revenue_growth} sub={`vs ${fmtMoney(p.previous.revenue)} before`} />
              <Stat icon={ShoppingBag} label="Orders" value={p.orders} growth={p.orders_growth} sub={`Avg ${fmtMoney(p.aov)}`} />
            </div>

            {/* Online now + trend */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              <Section
                title="Who's online"
                subtitle="Refreshes every 30 seconds"
                action={<span className="flex items-center gap-1.5 text-xs font-black text-emerald-600"><span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />{online.length} live</span>}
              >
                <div className="space-y-2 max-h-[340px] overflow-y-auto">
                  {online.length === 0 ? (
                    <p className="text-sm text-neutral-400 font-bold py-8 text-center">Nobody is online right now</p>
                  ) : online.map((u) => (
                    <div key={u.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-800/40">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                          <span className="font-bold text-sm text-neutral-900 dark:text-white truncate">{u.name}</span>
                          <RoleBadge role={u.role} />
                        </div>
                        <div className="text-xs text-neutral-500 truncate ml-4">{u.current_page || u.email}</div>
                      </div>
                      <span className="text-[10px] font-bold text-neutral-400 whitespace-nowrap">{timeAgo(u.last_active)}</span>
                    </div>
                  ))}
                </div>
              </Section>

              <div className="xl:col-span-2">
                <Section title="Daily activity" subtitle="Unique active users, product views and orders per day">
                  <div className="h-[320px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={report.daily}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" opacity={0.4} />
                        <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#94A3B8' }}
                          tickFormatter={(d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} />
                        <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#94A3B8' }} allowDecimals={false} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Area type="monotone" dataKey="views" name="Product views" stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.12} strokeWidth={2} />
                        <Area type="monotone" dataKey="active_users" name="Active users" stroke="#10B981" fill="#10B981" fillOpacity={0.12} strokeWidth={2} />
                        <Area type="monotone" dataKey="orders" name="Orders" stroke="#EF4444" fill="#EF4444" fillOpacity={0.12} strokeWidth={2} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </Section>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-2 overflow-x-auto pb-1">
              {TABS.map((t) => (
                <button key={t.key} onClick={() => setTab(t.key)}
                  className={`h-9 px-4 rounded-xl text-xs font-black whitespace-nowrap ${tab === t.key ? 'bg-red-600 text-white' : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-800'}`}>
                  {t.label}{t.key === 'inactive' ? ` (${report.inactive_distributors.length})` : ''}
                </button>
              ))}
            </div>

            {tab === 'users' && (
              <Section title="Most active users" subtitle="Ranked by logins, product views and orders in the selected period">
                <Table
                  columns={[
                    { key: 'rank', label: '#', render: (r) => report.most_active_users.indexOf(r) + 1 },
                    { key: 'name', label: 'User', render: (r) => <span className="font-bold">{r.name}</span> },
                    { key: 'role', label: 'Role', render: (r) => <RoleBadge role={r.role} /> },
                    { key: 'city', label: 'City' },
                    { key: 'logins', label: 'Logins', align: 'right' },
                    { key: 'product_views', label: 'Views', align: 'right' },
                    { key: 'orders', label: 'Orders', align: 'right' },
                    { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => fmtMoney(r.revenue) },
                    { key: 'last_active', label: 'Last seen', align: 'right', render: (r) => timeAgo(r.last_active) },
                  ]}
                  rows={report.most_active_users}
                />
              </Section>
            )}

            {tab === 'products' && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <Section title="Most viewed products" subtitle="Conversion = share of viewers who ordered it">
                  <Table
                    columns={[
                      { key: 'name', label: 'Product', render: (r) => <button onClick={() => navigate(`/product/${r.product_id}`)} className="font-bold text-left hover:text-red-600">{r.name}</button> },
                      { key: 'views', label: 'Views', align: 'right' },
                      { key: 'unique_viewers', label: 'Viewers', align: 'right' },
                      { key: 'units_ordered', label: 'Units sold', align: 'right' },
                      { key: 'conversion_rate', label: 'Conv.', align: 'right', render: (r) => (
                        <span className={r.conversion_rate === 0 ? 'text-red-600 font-bold' : ''}>{r.conversion_rate}%</span>
                      ) },
                    ]}
                    rows={report.most_viewed_products}
                    empty="No product views recorded yet — views are tracked from now on"
                  />
                </Section>
                <Section title="Best sellers" subtitle="By units ordered (cancelled orders excluded)">
                  <div className="h-[260px] mb-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={report.best_sellers.slice(0, 8)} layout="vertical" margin={{ left: 10 }}>
                        <XAxis type="number" hide />
                        <YAxis type="category" dataKey="name" width={140} tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#94A3B8' }} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar dataKey="units" name="Units" fill="#EF4444" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <Table
                    columns={[
                      { key: 'name', label: 'Product', render: (r) => <span className="font-bold">{r.name}</span> },
                      { key: 'units', label: 'Units', align: 'right' },
                      { key: 'orders', label: 'Orders', align: 'right' },
                      { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => fmtMoney(r.revenue) },
                    ]}
                    rows={report.best_sellers}
                  />
                </Section>
              </div>
            )}

            {tab === 'sales' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <Stat icon={IndianRupee} label="Average order value" value={fmtMoney(p.aov)} />
                  <Stat icon={Users} label="Buying distributors" value={p.buyers} sub={`${p.view_to_order_rate}% of viewers ordered`} />
                  <Stat icon={TrendingDown} label="Cancellation rate" value={`${p.cancellation_rate}%`} sub={`${p.cancelled} cancelled`} />
                  <Stat icon={Clock} label="Avg time to ship" value={p.avg_hours_to_ship != null ? `${p.avg_hours_to_ship} hrs` : '—'} />
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  <Section title="Daily revenue">
                    <div className="h-[280px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={report.daily}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" opacity={0.4} />
                          <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#94A3B8' }}
                            tickFormatter={(d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} />
                          <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#94A3B8' }} tickFormatter={(v) => (v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`)} />
                          <Tooltip contentStyle={tooltipStyle} formatter={(v) => fmtMoney(v)} />
                          <Bar dataKey="revenue" name="Revenue" fill="#111827" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </Section>
                  <Section title="Orders by status">
                    <Table
                      columns={[
                        { key: 'status', label: 'Status', render: (r) => <span className="font-bold capitalize">{r.status}</span> },
                        { key: 'count', label: 'Orders', align: 'right' },
                        { key: 'share', label: 'Share', align: 'right', render: (r) => `${p.orders ? Math.round((r.count / p.orders) * 100) : 0}%` },
                      ]}
                      rows={Object.entries(p.status_breakdown).map(([status, count]) => ({ id: status, status, count }))}
                    />
                  </Section>
                </div>
                <Section title="Sales team performance" subtitle="Orders from the distributors assigned to each salesperson">
                  <Table
                    columns={[
                      { key: 'salesperson', label: 'Salesperson', render: (r) => <span className="font-bold">{r.salesperson}</span> },
                      { key: 'distributors', label: 'Ordering distributors', align: 'right' },
                      { key: 'orders', label: 'Orders', align: 'right' },
                      { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => fmtMoney(r.revenue) },
                    ]}
                    rows={report.sales_team}
                  />
                </Section>
              </div>
            )}

            {tab === 'inactive' && (
              <Section
                title="Inactive distributors"
                subtitle={`No portal activity in the last 30 days · ${s.never_logged_in} have never logged in`}
                action={<UserX className="w-5 h-5 text-neutral-400" />}
              >
                <Table
                  columns={[
                    { key: 'name', label: 'Distributor', render: (r) => <span className="font-bold">{r.name}</span> },
                    { key: 'email', label: 'Email' },
                    { key: 'city', label: 'City' },
                    { key: 'salesperson', label: 'Salesperson' },
                    { key: 'last_active', label: 'Last seen', align: 'right', render: (r) => timeAgo(r.last_active || r.last_login) },
                  ]}
                  rows={report.inactive_distributors}
                  empty="Every distributor has been active in the last 30 days"
                />
              </Section>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ReportsDashboard;
