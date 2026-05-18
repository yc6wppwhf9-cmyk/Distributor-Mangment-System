import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle, Clock, Package, TrendingUp, Search,
  RefreshCw, X, Inbox, Truck, LogOut, AlertCircle,
  IndianRupee, Tag, BarChart2, Menu, ClipboardList,
} from 'lucide-react';
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer
} from 'recharts';
import api from '@/utils/api';
import { getUser, logout } from '../utils/auth';
import { useNavigate } from 'react-router-dom';

const STATUS_CONFIG = {
  processing: { label: 'Processing', pill: 'bg-amber-100 text-amber-700',  dot: 'bg-amber-400',  icon: Clock        },
  confirmed:  { label: 'Confirmed',  pill: 'bg-blue-100 text-blue-700',    dot: 'bg-blue-500',   icon: CheckCircle  },
  shipped:    { label: 'Shipped',    pill: 'bg-violet-100 text-violet-700', dot: 'bg-violet-500', icon: Truck        },
  cancelled:  { label: 'Cancelled',  pill: 'bg-red-100 text-red-600',       dot: 'bg-red-500',    icon: AlertCircle  },
};

const NAV_ITEMS = ['processing', 'confirmed', 'shipped', 'cancelled', 'all', 'analytics'];

const Badge = ({ status }) => {
  const c = STATUS_CONFIG[status] || STATUS_CONFIG.processing;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${c.pill}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${c.dot}`} />
      {c.label}
    </span>
  );
};

export default function SalesDashboard() {
  const [orders, setOrders]         = useState([]);
  const [loading, setLoading]       = useState(true);
  const [activeStatus, setActive]   = useState('processing');
  const [search, setSearch]         = useState('');
  const [selected, setSelected]     = useState(null);
  const [updatingId, setUpdatingId] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [allCounts, setAllCounts]       = useState({});
  const [allOrdersData, setAllOrdersData] = useState([]);

  const [showPropose, setShowPropose]   = useState(false);
  const [proposeReason, setProposeReason] = useState('');
  const [proposingId, setProposingId]   = useState(null);
  const [myApprovals, setMyApprovals]   = useState({});
  const [proposedItemPrices, setProposedItemPrices] = useState({});

  const user     = getUser();
  const navigate = useNavigate();

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: 200 };
      if (activeStatus !== 'all' && activeStatus !== 'analytics') params.status = activeStatus;
      if (search.trim()) params.search = search.trim();
      const res = await api.get('/orders', { params });
      setOrders(res.data);
    } catch { toast.error('Failed to load orders'); }
    finally { setLoading(false); }
  }, [activeStatus, search]);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);

  // Load all orders for counts + analytics
  useEffect(() => {
    api.get('/orders', { params: { limit: 500 } }).then(res => {
      const data = res.data || [];
      setAllOrdersData(data);
      const c = data.reduce((acc, o) => { acc[o.status] = (acc[o.status] || 0) + 1; return acc; }, {});
      setAllCounts(c);
    }).catch(() => {});
  }, [orders]);

  useEffect(() => {
    api.get('/price-approvals/my').then(res => {
      const map = {};
      (res.data || []).forEach(a => { map[a.order_id] = a; });
      setMyApprovals(map);
    }).catch(() => {});
  }, [orders]);

  useEffect(() => {
    if (selected && showPropose) {
      const prices = {};
      selected.items?.forEach(item => {
        const key = `${item.product_id}_${item.color || 'default'}`;
        prices[key] = item.price;
      });
      setProposedItemPrices(prices);
    }
  }, [selected, showPropose]);

  const currentProposedTotal = useMemo(() => {
    if (!selected || !showPropose) return 0;
    return selected.items?.reduce((acc, item) => {
      const key = `${item.product_id}_${item.color || 'default'}`;
      return acc + ((proposedItemPrices[key] || item.price) * item.quantity);
    }, 0) || 0;
  }, [selected, showPropose, proposedItemPrices]);

  const analytics = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const confirmed  = allOrdersData.filter(o => ['confirmed', 'shipped'].includes(o.status));
    const gmvTotal   = confirmed.reduce((s, o) => s + o.total_amount, 0);
    const gmvMonth   = confirmed.filter(o => new Date(o.created_at) >= monthStart).reduce((s, o) => s + o.total_amount, 0);
    const ordersMonth = allOrdersData.filter(o => new Date(o.created_at) >= monthStart).length;
    const avgOrderValue = allOrdersData.length > 0 ? allOrdersData.reduce((s, o) => s + o.total_amount, 0) / allOrdersData.length : 0;

    const distMap = {};
    allOrdersData.forEach(o => {
      if (!distMap[o.user_name]) distMap[o.user_name] = { name: o.user_name, gmv: 0, orders: 0 };
      distMap[o.user_name].gmv    += o.total_amount;
      distMap[o.user_name].orders += 1;
    });
    const topDistributors = Object.values(distMap).sort((a, b) => b.gmv - a.gmv).slice(0, 5);

    const days = {};
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now); d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      days[key] = { date: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), orders: 0 };
    }
    allOrdersData.forEach(o => { const day = new Date(o.created_at).toISOString().slice(0, 10); if (days[day]) days[day].orders += 1; });

    return { gmvTotal, gmvMonth, ordersMonth, avgOrderValue, topDistributors, trendData: Object.values(days) };
  }, [allOrdersData]);

  const handleConfirm = async (orderId) => {
    setUpdatingId(orderId);
    try {
      await api.put(`/orders/${orderId}/status`, null, { params: { status: 'confirmed' } });
      toast.success('Order confirmed');
      if (selected?.id === orderId) setSelected(prev => ({ ...prev, status: 'confirmed' }));
      fetchOrders();
    } catch (err) { toast.error(err.response?.data?.detail || 'Failed to update'); }
    finally { setUpdatingId(null); }
  };

  const handleCancel = async (orderId) => {
    if (!window.confirm('Are you sure you want to cancel this order?')) return;
    setUpdatingId(orderId);
    try {
      await api.put(`/orders/${orderId}/cancel`);
      toast.success('Order cancelled');
      if (selected?.id === orderId) setSelected(prev => ({ ...prev, status: 'cancelled' }));
      fetchOrders();
    } catch (err) { toast.error(err.response?.data?.detail || 'Failed to cancel'); }
    finally { setUpdatingId(null); }
  };

  const handleProposePrice = async () => {
    const total = currentProposedTotal;
    if (total <= 0)                   return toast.error('Proposed total must be greater than 0');
    if (total >= selected.total_amount) return toast.error('Proposed total must be less than the original total');
    const items_approval = selected.items.map(item => {
      const key = `${item.product_id}_${item.color || 'default'}`;
      const proposed_mrp = proposedItemPrices[key] || item.price;
      return { product_id: item.product_id, product_name: item.product_name || 'Product', quantity: item.quantity, original_mrp: item.price, proposed_mrp, original_total: item.price * item.quantity, proposed_total: proposed_mrp * item.quantity };
    });
    setProposingId(selected.id);
    try {
      const res = await api.post('/price-approvals', { order_id: selected.id, proposed_amount: total, items_approval, reason: proposeReason.trim() || null });
      setMyApprovals(prev => ({ ...prev, [selected.id]: res.data }));
      toast.success('Price proposal sent to management');
      setShowPropose(false); setProposeReason('');
    } catch (err) { toast.error(err.response?.data?.detail || 'Failed to submit proposal'); }
    finally { setProposingId(null); }
  };

  const todayCount = allOrdersData.filter(o => new Date(o.created_at).toDateString() === new Date().toDateString()).length;

  const STAT_CHIPS = [
    { key: 'processing', label: 'Needs Action', color: 'text-amber-400'  },
    { key: 'confirmed',  label: 'Confirmed',    color: 'text-blue-400'   },
    { key: 'shipped',    label: 'Shipped',      color: 'text-violet-400' },
  ];

  const viewLabel = activeStatus === 'analytics' ? 'Analytics'
    : activeStatus === 'all' ? 'All Orders'
    : (STATUS_CONFIG[activeStatus]?.label || '') + ' Orders';

  return (
    <div className="flex h-screen bg-neutral-100 font-['Outfit'] overflow-hidden">

      {/* Mobile overlay */}
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/40 z-30 md:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* ── Dark Sidebar ─────────────────────────────────────────────────── */}
      <aside className={`
        fixed md:static inset-y-0 left-0 z-40
        w-64 bg-neutral-900 text-white flex flex-col
        transition-transform duration-300
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}>
        {/* Brand */}
        <div className="px-6 pt-8 pb-6 border-b border-neutral-800">
          <span className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">Priority Bags</span>
          <h1 className="text-2xl font-black uppercase tracking-wider mt-0.5">Sales</h1>
          <p className="text-[11px] text-neutral-500 mt-0.5">Order management & analytics</p>
        </div>

        {/* Stat chips */}
        <div className="px-4 py-4 space-y-2 border-b border-neutral-800">
          {STAT_CHIPS.map(s => (
            <div key={s.key} className="flex items-center justify-between bg-neutral-800 rounded-xl px-4 py-3">
              <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest">{s.label}</span>
              <span className={`text-xl font-black ${s.color}`}>{allCounts[s.key] || 0}</span>
            </div>
          ))}
          <div className="flex items-center justify-between bg-neutral-800 rounded-xl px-4 py-3">
            <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest">Today</span>
            <span className="text-xl font-black text-white">{todayCount}</span>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 px-4 py-4 space-y-0.5 overflow-y-auto">
          {NAV_ITEMS.map(s => {
            const isAnalytics = s === 'analytics';
            const Icon  = isAnalytics ? BarChart2 : (STATUS_CONFIG[s]?.icon || Inbox);
            const label = isAnalytics ? 'Analytics' : s === 'all' ? 'All Orders' : STATUS_CONFIG[s]?.label;
            const count = s === 'all'
              ? Object.values(allCounts).reduce((a, b) => a + b, 0)
              : isAnalytics ? null
              : (allCounts[s] || 0);
            const active = activeStatus === s;
            return (
              <button
                key={s}
                onClick={() => { setActive(s); setSelected(null); setSidebarOpen(false); }}
                className={`w-full flex items-center justify-between px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
                  active ? 'bg-white text-neutral-900' : 'text-neutral-400 hover:bg-neutral-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  {label}
                </span>
                {count > 0 && (
                  <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${active ? 'bg-neutral-900/10 text-neutral-700' : 'bg-neutral-800 text-neutral-400'}`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* User + logout */}
        <div className="px-4 pb-6 border-t border-neutral-800 pt-4">
          <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-neutral-800 mb-2">
            <div className="w-8 h-8 rounded-full bg-neutral-700 flex items-center justify-center text-xs font-black text-white flex-shrink-0">
              {user?.name?.[0]?.toUpperCase() || 'S'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black text-white truncate">{user?.name || 'Sales'}</p>
              <p className="text-[10px] text-neutral-500 truncate">{user?.email || ''}</p>
            </div>
          </div>
          <button
            onClick={() => { logout(); navigate('/login'); }}
            className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-neutral-400 hover:bg-neutral-800 hover:text-white text-xs font-bold transition-colors"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </aside>

      {/* ── Main content ─────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col overflow-hidden">

        {/* Mobile top bar */}
        <header className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-neutral-200">
          <button onClick={() => setSidebarOpen(true)} className="p-2 rounded-xl hover:bg-neutral-100 transition-colors">
            <Menu className="w-5 h-5 text-neutral-600" />
          </button>
          <span className="text-sm font-black uppercase tracking-widest text-neutral-900">{viewLabel}</span>
          <div className="w-9" />
        </header>

        {/* Toolbar */}
        <div className="bg-white border-b border-neutral-200 px-5 py-3 flex items-center gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-black text-neutral-900 uppercase tracking-widest hidden md:block">{viewLabel}</h2>
            {activeStatus !== 'analytics' && (
              <p className="text-[10px] text-neutral-400 font-medium">{orders.length} order{orders.length !== 1 ? 's' : ''}</p>
            )}
          </div>
          {activeStatus !== 'analytics' && (
            <div className="ml-auto flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search orders..."
                  className="pl-8 pr-3 py-2 rounded-xl border border-neutral-200 bg-neutral-50 text-xs text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-500 w-36 sm:w-52"
                />
              </div>
              <button onClick={fetchOrders} className="p-2 rounded-xl border border-neutral-200 text-neutral-500 hover:text-neutral-900 transition-colors" title="Refresh">
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Content area */}
        <div className="flex-1 flex overflow-hidden">

          {/* Order list / Analytics */}
          <div className={`flex-1 overflow-y-auto ${selected && activeStatus !== 'analytics' ? 'hidden md:block' : ''}`}>

            {activeStatus === 'analytics' ? (
              <div className="p-5 space-y-4 max-w-3xl">
                {/* KPI row */}
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: 'Total GMV',       value: `₹${Math.round(analytics.gmvTotal).toLocaleString('en-IN')}`,       color: 'text-neutral-900' },
                    { label: 'This Month',       value: `₹${Math.round(analytics.gmvMonth).toLocaleString('en-IN')}`,       color: 'text-green-600'   },
                    { label: 'Total Orders',     value: allOrdersData.length,                                                color: 'text-neutral-900' },
                    { label: 'Avg Order Value',  value: `₹${Math.round(analytics.avgOrderValue).toLocaleString('en-IN')}`,  color: 'text-neutral-900' },
                  ].map(k => (
                    <div key={k.label} className="bg-white rounded-2xl border border-neutral-200 p-4">
                      <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-1">{k.label}</p>
                      <p className={`text-xl font-black leading-tight ${k.color}`}>{k.value}</p>
                    </div>
                  ))}
                </div>

                {/* Top Distributors */}
                <div className="bg-white rounded-2xl border border-neutral-200 p-5">
                  <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-4">Top Distributors by GMV</p>
                  {analytics.topDistributors.length > 0 ? (
                    <ResponsiveContainer width="100%" height={160}>
                      <BarChart data={analytics.topDistributors} layout="vertical" margin={{ left: 0, right: 16, top: 0, bottom: 0 }}>
                        <XAxis type="number" tick={{ fontSize: 9 }} tickFormatter={v => `₹${(v/1000).toFixed(0)}k`} />
                        <YAxis type="category" dataKey="name" tick={{ fontSize: 9, fontWeight: 700 }} width={90} />
                        <Tooltip formatter={v => [`₹${Math.round(v).toLocaleString('en-IN')}`, 'GMV']} />
                        <Bar dataKey="gmv" fill="#171717" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : <p className="text-xs text-neutral-400 text-center py-6">No data yet</p>}
                </div>

                {/* Status breakdown */}
                <div className="bg-white rounded-2xl border border-neutral-200 p-5">
                  <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-4">Orders by Status</p>
                  <div className="space-y-3">
                    {Object.entries(allCounts).map(([status, count]) => {
                      const total = Object.values(allCounts).reduce((a, b) => a + b, 0);
                      const pct = total > 0 ? (count / total * 100).toFixed(0) : 0;
                      return (
                        <div key={status} className="flex items-center gap-3">
                          <span className="text-[10px] font-black text-neutral-500 w-20 uppercase shrink-0">{STATUS_CONFIG[status]?.label || status}</span>
                          <div className="flex-1 bg-neutral-100 rounded-full h-1.5">
                            <div className="h-1.5 rounded-full bg-neutral-900 transition-all" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-[10px] font-black text-neutral-700 w-6 text-right shrink-0">{count}</span>
                        </div>
                      );
                    })}
                    {Object.keys(allCounts).length === 0 && <p className="text-xs text-neutral-400 text-center py-4">No data yet</p>}
                  </div>
                </div>

                {/* 30-day trend */}
                <div className="bg-white rounded-2xl border border-neutral-200 p-5">
                  <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-4">Orders — Last 30 Days</p>
                  <ResponsiveContainer width="100%" height={150}>
                    <LineChart data={analytics.trendData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 8 }} interval={6} />
                      <YAxis tick={{ fontSize: 9 }} allowDecimals={false} width={24} />
                      <Tooltip />
                      <Line type="monotone" dataKey="orders" stroke="#171717" strokeWidth={2} dot={false} name="Orders" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

            ) : loading ? (
              <div className="flex justify-center py-24">
                <div className="w-8 h-8 border-4 border-neutral-200 border-t-neutral-900 rounded-full animate-spin" />
              </div>
            ) : orders.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full py-24 text-center">
                <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center mb-4 shadow-sm">
                  <Inbox className="w-7 h-7 text-neutral-300" />
                </div>
                <p className="text-sm font-bold text-neutral-400">No orders here</p>
              </div>
            ) : (
              <div className="divide-y divide-neutral-200 bg-white">
                {orders.map(order => {
                  const isSelected = selected?.id === order.id;
                  return (
                    <div
                      key={order.id}
                      onClick={() => setSelected(isSelected ? null : order)}
                      className={`flex items-center gap-4 px-5 py-4 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-neutral-50 border-l-2 border-neutral-900'
                          : 'hover:bg-neutral-50 border-l-2 border-transparent'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-xs font-black text-neutral-900">#{order.order_number}</span>
                          <Badge status={order.status} />
                        </div>
                        <p className="text-[11px] font-semibold text-neutral-600 truncate">{order.user_name}</p>
                        <p className="text-[10px] text-neutral-400 truncate hidden sm:block">
                          {order.items?.slice(0, 2).map(i => `${i.product_name || 'Item'} ×${i.quantity}`).join(', ')}
                          {order.items?.length > 2 && ` +${order.items.length - 2} more`}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-black text-neutral-900">₹{Math.round(order.total_amount).toLocaleString('en-IN')}</p>
                        <p className="text-[10px] text-neutral-400 mt-0.5">
                          {new Date(order.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                        </p>
                      </div>
                      {order.status === 'processing' && (
                        <div className="hidden sm:flex gap-2 shrink-0">
                          <button
                            onClick={e => { e.stopPropagation(); handleConfirm(order.id); }}
                            disabled={updatingId === order.id}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-neutral-900 hover:bg-neutral-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors disabled:opacity-50"
                          >
                            {updatingId === order.id
                              ? <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                              : <><CheckCircle className="w-3 h-3" /> Confirm</>}
                          </button>
                          <button
                            onClick={e => { e.stopPropagation(); handleCancel(order.id); }}
                            disabled={updatingId === order.id}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-600 border border-red-100 hover:bg-red-100 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors disabled:opacity-50"
                          >
                            <X className="w-3 h-3" /> Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ── Order Detail Panel ────────────────────────────────────────── */}
          {selected && (
            <div className="w-full md:w-80 lg:w-96 shrink-0 bg-white border-l border-neutral-200 flex flex-col overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 bg-neutral-50">
                <div>
                  <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest">Order Details</p>
                  <h2 className="text-base font-black text-neutral-900">#{selected.order_number}</h2>
                </div>
                <button onClick={() => setSelected(null)} className="p-1.5 hover:bg-neutral-200 rounded-lg transition-colors">
                  <X className="w-4 h-4 text-neutral-500" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto">
                {/* Status + date */}
                <div className="px-5 py-4 flex items-center justify-between border-b border-neutral-100">
                  <Badge status={selected.status} />
                  <span className="text-[10px] text-neutral-400">
                    {new Date(selected.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                {/* Distributor */}
                <div className="px-5 py-4 border-b border-neutral-100">
                  <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-2">Distributor</p>
                  <p className="text-sm font-bold text-neutral-900">{selected.user_name}</p>
                  <p className="text-xs text-neutral-500">{selected.user_email}</p>
                </div>

                {/* Ship to */}
                {selected.shipping_address && (
                  <div className="px-5 py-4 border-b border-neutral-100">
                    <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-2">Ship To</p>
                    <p className="text-sm font-bold text-neutral-900">{selected.shipping_address.name}</p>
                    <p className="text-xs text-neutral-500 mt-0.5">{selected.shipping_address.address}</p>
                    <p className="text-xs text-neutral-500">{selected.shipping_address.city}, {selected.shipping_address.state} – {selected.shipping_address.pincode}</p>
                    {selected.shipping_address.phone && <p className="text-xs text-neutral-500 mt-0.5">+91 {selected.shipping_address.phone}</p>}
                  </div>
                )}

                {/* Items */}
                <div className="px-5 py-4">
                  <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-3">Items ({selected.items?.length})</p>
                  <div className="space-y-2">
                    {selected.items?.map((item, idx) => (
                      <div key={idx} className="flex items-start justify-between gap-3 py-2 border-b border-neutral-50 last:border-0">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-neutral-900 leading-tight">{item.product_name || 'Product'}</p>
                          <p className="text-[10px] text-neutral-400 mt-0.5">{item.color} · Qty {item.quantity}</p>
                        </div>
                        <span className="text-xs font-black text-neutral-900 shrink-0">₹{Math.round(item.price * item.quantity).toLocaleString('en-IN')}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between items-center mt-4 pt-3 border-t border-neutral-200">
                    <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest flex items-center gap-1">
                      <IndianRupee className="w-3 h-3" /> Total
                    </span>
                    <span className="text-base font-black text-neutral-900">₹{Math.round(selected.total_amount).toLocaleString('en-IN')}</span>
                  </div>
                </div>
              </div>

              {/* Price Approval Status */}
              {myApprovals[selected.id] && (
                <div className={`mx-5 my-3 px-4 py-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                  myApprovals[selected.id].status === 'processing' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                  myApprovals[selected.id].status === 'approved'   ? 'bg-green-50 text-green-700 border border-green-200' :
                  'bg-red-50 text-red-700 border border-red-200'
                }`}>
                  <Tag className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Price proposal <strong className="uppercase">{myApprovals[selected.id].status}</strong>
                    {' — '}₹{Math.round(myApprovals[selected.id].proposed_amount).toLocaleString('en-IN')}
                    {myApprovals[selected.id].rejection_reason && ` · ${myApprovals[selected.id].rejection_reason}`}
                  </span>
                </div>
              )}

              {/* Propose Price Form */}
              {selected.status === 'processing' && showPropose && !myApprovals[selected.id] && (
                <div className="px-5 py-4 border-t border-neutral-100 space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest">Propose Item Prices</p>
                    <span className="text-[10px] font-black text-neutral-600 bg-neutral-100 px-2 py-0.5 rounded">EDIT MRP BELOW</span>
                  </div>
                  <div className="space-y-3">
                    {selected.items?.map((item, idx) => {
                      const key = `${item.product_id}_${item.color || 'default'}`;
                      return (
                        <div key={idx} className="bg-neutral-50 p-2.5 rounded-xl border border-neutral-100">
                          <div className="flex justify-between items-start mb-2">
                            <div className="min-w-0">
                              <p className="text-[10px] font-bold text-neutral-900 truncate">{item.product_name}</p>
                              <p className="text-[9px] text-neutral-400 mt-0.5">{item.color} · Qty {item.quantity}</p>
                            </div>
                            <p className="text-[9px] font-black text-neutral-400 line-through">₹{item.price}</p>
                          </div>
                          <div className="relative">
                            <IndianRupee className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-neutral-400" />
                            <input
                              type="number"
                              value={proposedItemPrices[key] || ''}
                              onChange={e => setProposedItemPrices(prev => ({ ...prev, [key]: Number(e.target.value) }))}
                              className="w-full pl-7 pr-3 py-1.5 rounded-lg border border-neutral-200 bg-white text-xs font-black text-neutral-900 focus:outline-none focus:border-neutral-900"
                              placeholder="New MRP"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="bg-neutral-100 p-3 rounded-xl flex justify-between items-center">
                    <span className="text-[10px] font-black text-neutral-600 uppercase tracking-widest">Proposed Total</span>
                    <span className="text-sm font-black text-neutral-900">₹{Math.round(currentProposedTotal).toLocaleString('en-IN')}</span>
                  </div>
                  <textarea value={proposeReason} onChange={e => setProposeReason(e.target.value)}
                    placeholder="Reason for price change (optional)" rows={2}
                    className="w-full px-3 py-2 rounded-lg border border-neutral-200 bg-white text-[11px] text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-500 resize-none" />
                  <div className="flex gap-2">
                    <button onClick={handleProposePrice} disabled={proposingId === selected.id}
                      className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-black text-[10px] uppercase tracking-widest rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors">
                      {proposingId === selected.id
                        ? <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : <><Tag className="w-3.5 h-3.5" /> Submit Proposal</>}
                    </button>
                    <button onClick={() => setShowPropose(false)}
                      className="px-4 py-2.5 rounded-lg border border-neutral-200 text-neutral-500 text-[10px] font-black uppercase tracking-widest hover:bg-neutral-50 transition-colors">
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Confirm / Cancel CTA */}
              {selected.status === 'processing' && (
                <div className="px-5 py-4 border-t border-neutral-100 space-y-2">
                  <div className="flex gap-2">
                    <button onClick={() => handleConfirm(selected.id)} disabled={updatingId === selected.id}
                      className="flex-1 py-3 bg-neutral-900 hover:bg-neutral-700 text-white font-black uppercase tracking-widest rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 text-xs">
                      {updatingId === selected.id
                        ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : <><CheckCircle className="w-4 h-4" /> Confirm Order</>}
                    </button>
                    <button onClick={() => handleCancel(selected.id)} disabled={updatingId === selected.id}
                      className="px-4 py-3 bg-red-50 text-red-600 border border-red-100 hover:bg-red-100 font-black uppercase tracking-widest rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 text-xs">
                      <X className="w-4 h-4" /> Cancel
                    </button>
                  </div>
                  {!myApprovals[selected.id] && !showPropose && (
                    <button onClick={() => setShowPropose(true)}
                      className="w-full py-2.5 border border-amber-300 text-amber-600 font-black uppercase tracking-widest rounded-xl flex items-center justify-center gap-2 hover:bg-amber-50 transition-colors text-xs">
                      <Tag className="w-3.5 h-3.5" /> Propose Price Change
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
