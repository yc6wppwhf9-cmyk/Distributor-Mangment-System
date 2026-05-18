import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, PieChart, Pie, Cell
} from 'recharts';
import {
  TrendingUp, Package, Users, IndianRupee, Clock, CheckCircle,
  XCircle, Tag, RefreshCw, LogOut, BarChart2, ShoppingBag, Award, Menu
} from 'lucide-react';
import api from '@/utils/api';
import { getUser, logout } from '../utils/auth';
import { useNavigate } from 'react-router-dom';

const STATUS_COLORS = { processing: '#f59e0b', confirmed: '#3b82f6', shipped: '#8b5cf6', cancelled: '#ef4444' };
const PIE_COLORS   = ['#171717', '#404040', '#737373', '#a3a3a3', '#d4d4d4'];

const TABS = [
  { key: 'overview',      label: 'Overview',         icon: BarChart2   },
  { key: 'approvals',     label: 'Approvals',        icon: Tag         },
  { key: 'sales',         label: 'Sales Team',       icon: TrendingUp  },
  { key: 'products',      label: 'Top Products',     icon: ShoppingBag },
  { key: 'distributors',  label: 'Top Distributors', icon: Award       },
];

export default function ManagementDashboard() {
  const [activeTab, setActiveTab]       = useState('overview');
  const [kpis, setKpis]                 = useState(null);
  const [trend, setTrend]               = useState([]);
  const [salesPerf, setSalesPerf]       = useState([]);
  const [topProducts, setTopProducts]   = useState([]);
  const [topDist, setTopDist]           = useState([]);
  const [approvals, setApprovals]       = useState([]);
  const [appFilter, setAppFilter]       = useState('processing');
  const [decidingId, setDecidingId]     = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectModal, setShowRejectModal] = useState(null);
  const [customAmounts, setCustomAmounts]     = useState({});
  const [loading, setLoading]           = useState(true);
  const [sidebarOpen, setSidebarOpen]   = useState(false);

  const user     = getUser();
  const navigate = useNavigate();

  const loadKpis     = useCallback(async () => { const r = await api.get('/management/dashboard');              setKpis(r.data);        }, []);
  const loadTrend    = useCallback(async () => { const r = await api.get('/management/order-trend');             setTrend(r.data);       }, []);
  const loadSales    = useCallback(async () => { const r = await api.get('/management/salesperson-performance'); setSalesPerf(r.data);   }, []);
  const loadProducts = useCallback(async () => { const r = await api.get('/management/top-products');            setTopProducts(r.data); }, []);
  const loadDist     = useCallback(async () => { const r = await api.get('/management/top-distributors');        setTopDist(r.data);     }, []);
  const loadApprovals = useCallback(async () => {
    const params = appFilter !== 'all' ? { status: appFilter } : {};
    const r = await api.get('/price-approvals', { params });
    setApprovals(r.data);
  }, [appFilter]);

  useEffect(() => {
    setLoading(true);
    Promise.all([loadKpis(), loadTrend(), loadSales(), loadProducts(), loadDist()])
      .catch(() => toast.error('Failed to load dashboard data'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadApprovals(); }, [loadApprovals]);

  const handleApprove = async (id) => {
    setDecidingId(id);
    try {
      const custom_amount = customAmounts[id] ? Number(customAmounts[id]) : null;
      await api.post(`/price-approvals/${id}/approve`, { custom_amount });
      toast.success(custom_amount ? 'Price approved with custom amount' : 'Price approved — order updated');
      setCustomAmounts(prev => { const n = { ...prev }; delete n[id]; return n; });
      loadApprovals(); loadKpis();
    } catch (err) { toast.error(err.response?.data?.detail || 'Failed to approve'); }
    finally { setDecidingId(null); }
  };

  const handleReject = async (id) => {
    setDecidingId(id);
    try {
      await api.post(`/price-approvals/${id}/reject`, { rejection_reason: rejectReason.trim() || null });
      toast.success('Price request rejected');
      setShowRejectModal(null); setRejectReason('');
      loadApprovals(); loadKpis();
    } catch (err) { toast.error(err.response?.data?.detail || 'Failed to reject'); }
    finally { setDecidingId(null); }
  };

  const statusCounts = kpis?.order_status_counts || {};
  const pieData = Object.entries(statusCounts).map(([name, value]) => ({ name, value }));
  const pendingApprovals = kpis?.processing_approvals || 0;

  const STAT_CHIPS = [
    { label: 'GMV This Month',  value: `₹${Math.round(kpis?.total_gmv_month || 0).toLocaleString('en-IN')}`, color: 'text-white'         },
    { label: 'Active Distrib.', value: kpis?.active_distributors_month || 0,                                  color: 'text-neutral-300'   },
    { label: 'Avg Order',       value: `₹${Math.round(kpis?.avg_order_value || 0).toLocaleString('en-IN')}`,  color: 'text-neutral-300'   },
    { label: 'Pending Approvals', value: pendingApprovals,                                                     color: pendingApprovals > 0 ? 'text-amber-400' : 'text-neutral-300' },
  ];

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
          <h1 className="text-2xl font-black uppercase tracking-wider mt-0.5">Management</h1>
          <p className="text-[11px] text-neutral-500 mt-0.5">Analytics & approvals</p>
        </div>

        {/* KPI chips */}
        <div className="px-4 py-4 space-y-2 border-b border-neutral-800">
          {STAT_CHIPS.map(s => (
            <div key={s.label} className="flex items-center justify-between bg-neutral-800 rounded-xl px-4 py-3">
              <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest leading-tight">{s.label}</span>
              <span className={`text-base font-black ${s.color} ml-2 text-right`}>{s.value}</span>
            </div>
          ))}
        </div>

        {/* Nav */}
        <nav className="flex-1 px-4 py-4 space-y-0.5 overflow-y-auto">
          {TABS.map(({ key, label, icon: Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                onClick={() => { setActiveTab(key); setSidebarOpen(false); }}
                className={`w-full flex items-center justify-between px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
                  active ? 'bg-white text-neutral-900' : 'text-neutral-400 hover:bg-neutral-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  {label}
                </span>
                {key === 'approvals' && pendingApprovals > 0 && (
                  <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${active ? 'bg-amber-500 text-white' : 'bg-amber-500/20 text-amber-400'}`}>
                    {pendingApprovals}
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
              {user?.name?.[0]?.toUpperCase() || 'M'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black text-white truncate">{user?.name || 'Management'}</p>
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
          <span className="text-sm font-black uppercase tracking-widest text-neutral-900">
            {TABS.find(t => t.key === activeTab)?.label}
          </span>
          <div className="w-9" />
        </header>

        {/* Scrollable content */}
        <main className="flex-1 overflow-y-auto p-5 md:p-8">

          {loading ? (
            <div className="flex justify-center py-24">
              <div className="w-8 h-8 border-4 border-neutral-200 border-t-neutral-900 rounded-full animate-spin" />
            </div>
          ) : (
            <>
              {/* ── Overview ────────────────────────────────────────────── */}
              {activeTab === 'overview' && (
                <div className="space-y-6 max-w-5xl">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    {[
                      { icon: IndianRupee, label: 'GMV This Month', value: `₹${Math.round(kpis?.total_gmv_month || 0).toLocaleString('en-IN')}` },
                      { icon: Users,       label: 'Active Distributors', value: kpis?.active_distributors_month || 0, sub: 'ordered this month' },
                      { icon: Package,     label: 'Avg Order Value', value: `₹${Math.round(kpis?.avg_order_value || 0).toLocaleString('en-IN')}` },
                      { icon: Tag,         label: 'Pending Approvals', value: pendingApprovals, sub: 'price change requests', highlight: pendingApprovals > 0 },
                    ].map(k => (
                      <div key={k.label} className="bg-white rounded-2xl border border-neutral-200 p-5 flex items-start gap-4">
                        <div className="w-10 h-10 rounded-xl bg-neutral-50 flex items-center justify-center shrink-0">
                          <k.icon className={`w-5 h-5 ${k.highlight ? 'text-amber-500' : 'text-neutral-600'}`} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-black uppercase tracking-[0.15em] text-neutral-400 mb-1">{k.label}</p>
                          <p className={`text-2xl font-black leading-none ${k.highlight ? 'text-amber-500' : 'text-neutral-900'}`}>{k.value}</p>
                          {k.sub && <p className="text-xs text-neutral-400 mt-1">{k.sub}</p>}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Order trend */}
                  <div className="bg-white rounded-2xl border border-neutral-200 p-6">
                    <div className="flex items-center justify-between mb-5">
                      <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900">Order Volume — Last 30 Days</h3>
                      <button onClick={loadTrend} className="text-neutral-400 hover:text-neutral-700 transition-colors"><RefreshCw className="w-4 h-4" /></button>
                    </div>
                    <ResponsiveContainer width="100%" height={220}>
                      <LineChart data={trend}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis dataKey="date" tick={{ fontSize: 10, fontWeight: 700 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="orders" stroke="#171717" strokeWidth={2.5} dot={false} name="Orders" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Status pie */}
                    <div className="bg-white rounded-2xl border border-neutral-200 p-6">
                      <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900 mb-5">Order Status Breakdown</h3>
                      <ResponsiveContainer width="100%" height={200}>
                        <PieChart>
                          <Pie data={pieData} cx="50%" cy="50%" outerRadius={75} dataKey="value" label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}>
                            {pieData.map((entry, i) => (
                              <Cell key={i} fill={STATUS_COLORS[entry.name] || PIE_COLORS[i % PIE_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>

                    {/* Sales leaderboard */}
                    <div className="bg-white rounded-2xl border border-neutral-200 p-6">
                      <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900 mb-4">Sales Leaderboard</h3>
                      <div className="space-y-3">
                        {salesPerf.slice(0, 5).map((s, i) => (
                          <div key={s.name} className="flex items-center gap-3">
                            <span className={`text-[10px] font-black w-5 text-center ${i === 0 ? 'text-amber-500' : 'text-neutral-400'}`}>#{i + 1}</span>
                            <span className="flex-1 text-xs font-bold text-neutral-900 truncate">{s.name}</span>
                            <span className="text-xs font-black text-neutral-900">₹{Math.round(s.gmv).toLocaleString('en-IN')}</span>
                            <span className="text-[10px] text-neutral-400">{s.orders} orders</span>
                          </div>
                        ))}
                        {salesPerf.length === 0 && <p className="text-xs text-neutral-400 text-center py-4">No data yet</p>}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ── Price Approvals ─────────────────────────────────────── */}
              {activeTab === 'approvals' && (
                <div className="space-y-5 max-w-3xl">
                  <div className="flex items-center gap-2 flex-wrap">
                    {['processing', 'approved', 'rejected', 'all'].map(f => (
                      <button
                        key={f}
                        onClick={() => setAppFilter(f)}
                        className={`px-4 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wider transition-all ${
                          appFilter === f ? 'bg-neutral-900 text-white' : 'bg-white border border-neutral-200 text-neutral-500 hover:border-neutral-500'
                        }`}
                      >
                        {f}
                        {f === 'processing' && pendingApprovals > 0 && (
                          <span className="ml-1.5 bg-amber-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full">{pendingApprovals}</span>
                        )}
                      </button>
                    ))}
                  </div>

                  {approvals.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-12 text-center">
                      <Tag className="w-8 h-8 text-neutral-300 mx-auto mb-3" />
                      <p className="text-sm font-bold text-neutral-400">No {appFilter} approval requests</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {approvals.map(a => (
                        <div key={a.id} className="bg-white rounded-2xl border border-neutral-200 p-5">
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-black text-neutral-900">Order #{a.order_number}</span>
                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                                  a.status === 'processing' ? 'bg-amber-100 text-amber-700' :
                                  a.status === 'approved'   ? 'bg-green-100 text-green-700' :
                                  'bg-red-100 text-red-700'
                                }`}>{a.status}</span>
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-neutral-800">{a.salesperson_name}</span>
                                {a.salesperson_zone && (
                                  <span className="px-2 py-0.5 bg-neutral-100 text-neutral-600 text-[9px] font-black uppercase tracking-widest rounded-md">{a.salesperson_zone}</span>
                                )}
                                <span className="text-neutral-400 text-xs">→</span>
                                <span className="text-xs font-bold text-neutral-600">{a.distributor_name}</span>
                              </div>
                              {a.reason && <p className="text-xs text-neutral-400 italic">"{a.reason}"</p>}
                              {a.rejection_reason && <p className="text-xs text-red-500">Rejected: {a.rejection_reason}</p>}
                              <p className="text-[10px] text-neutral-400">{new Date(a.requested_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-[10px] text-neutral-400 uppercase tracking-wider mb-0.5">Original → Proposed</p>
                              <p className="text-xs text-neutral-400 line-through">₹{Math.round(a.original_amount).toLocaleString('en-IN')}</p>
                              <p className="text-lg font-black text-neutral-900">₹{Math.round(a.proposed_amount).toLocaleString('en-IN')}</p>
                              <p className="text-[10px] font-bold text-red-500">-{Math.round((1 - a.proposed_amount / a.original_amount) * 100)}% discount</p>
                            </div>
                          </div>

                          {(a.items_approval || a.items) && (
                            <div className="mt-4 rounded-xl border border-neutral-100 overflow-hidden">
                              <div className="bg-neutral-50 px-3 py-2 flex items-center justify-between">
                                <span className="text-[9px] font-black uppercase tracking-widest text-neutral-400">Items Breakdown</span>
                                <span className="text-[9px] font-bold text-neutral-400">{a.total_quantity} units total</span>
                              </div>
                              <div className="divide-y divide-neutral-50">
                                {(a.items_approval || a.items).map((item, idx) => (
                                  <div key={idx} className="px-3 py-2 flex items-center gap-3">
                                    <div className="flex-1 min-w-0">
                                      <p className="text-xs font-bold text-neutral-900 truncate">{item.product_name || item.product_id}</p>
                                      <p className="text-[10px] text-neutral-400">Qty: {item.quantity}</p>
                                    </div>
                                    <div className="text-right shrink-0">
                                      {item.original_mrp !== undefined ? (
                                        <>
                                          <div className="flex items-center gap-2 justify-end">
                                            <span className="text-[10px] text-neutral-400 line-through">₹{item.original_mrp}</span>
                                            <span className="text-xs font-black text-neutral-900">₹{item.proposed_mrp}</span>
                                          </div>
                                          <p className="text-[10px] font-bold text-neutral-500">Total: ₹{item.proposed_total}</p>
                                        </>
                                      ) : (
                                        <p className="text-xs font-black text-neutral-700">{item.quantity} × ₹{Number(item.price).toLocaleString('en-IN')}</p>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {a.status === 'processing' && (
                            <div className="mt-4 pt-4 border-t border-neutral-100 space-y-4">
                              <div className="bg-neutral-50 p-3 rounded-xl border border-neutral-200">
                                <p className="text-[9px] font-black text-neutral-500 uppercase tracking-widest mb-2">Custom Approved Amount (optional)</p>
                                <div className="flex gap-2">
                                  <div className="relative flex-1">
                                    <IndianRupee className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
                                    <input
                                      type="number"
                                      value={customAmounts[a.id] || ''}
                                      onChange={e => setCustomAmounts(prev => ({ ...prev, [a.id]: e.target.value }))}
                                      placeholder={`Enter custom amount (proposed: ₹${Math.round(a.proposed_amount).toLocaleString('en-IN')})`}
                                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-neutral-200 bg-white text-sm font-bold text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-500"
                                    />
                                  </div>
                                  {customAmounts[a.id] && (
                                    <button onClick={() => setCustomAmounts(prev => { const n = { ...prev }; delete n[a.id]; return n; })}
                                      className="px-3 text-[10px] font-black text-neutral-400 hover:text-red-500 uppercase tracking-widest transition-colors">Clear</button>
                                  )}
                                </div>
                              </div>
                              <div className="flex gap-3">
                                <button onClick={() => handleApprove(a.id)} disabled={decidingId === a.id}
                                  className="flex-1 flex items-center justify-center gap-2 px-5 py-3 bg-green-600 hover:bg-green-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all disabled:opacity-50">
                                  {decidingId === a.id
                                    ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                    : <><CheckCircle className="w-4 h-4" /> {customAmounts[a.id] ? 'Confirm Custom MRP' : 'Approve Proposed'}</>}
                                </button>
                                <button onClick={() => setShowRejectModal(a.id)}
                                  className="flex items-center gap-2 px-5 py-3 border border-red-200 text-red-600 hover:bg-red-50 rounded-xl text-xs font-black uppercase tracking-wider transition-colors">
                                  <XCircle className="w-4 h-4" /> Deny
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ── Sales Team ──────────────────────────────────────────── */}
              {activeTab === 'sales' && (
                <div className="space-y-5 max-w-4xl">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-6">
                    <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900 mb-5">GMV by Salesperson</h3>
                    <ResponsiveContainer width="100%" height={280}>
                      <BarChart data={salesPerf} layout="vertical" margin={{ left: 0, right: 16, top: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={v => `₹${(v/1000).toFixed(0)}k`} />
                        <YAxis type="category" dataKey="name" tick={{ fontSize: 10, fontWeight: 700 }} width={90} />
                        <Tooltip formatter={v => [`₹${Math.round(v).toLocaleString('en-IN')}`, 'GMV']} />
                        <Bar dataKey="gmv" fill="#171717" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
                    <div className="px-5 py-4 border-b border-neutral-100">
                      <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900">Performance Table</h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[480px]">
                        <thead>
                          <tr className="border-b border-neutral-100">
                            {['#', 'Name', 'Zone', 'Orders', 'GMV'].map((h, i) => (
                              <th key={h} className={`px-4 py-3 text-[10px] font-black uppercase tracking-widest text-neutral-400 ${i >= 3 ? 'text-right' : 'text-left'}`}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-50">
                          {salesPerf.map((s, i) => (
                            <tr key={s.name} className="hover:bg-neutral-50 transition-colors">
                              <td className="px-4 py-3 text-xs font-black text-neutral-400">#{i+1}</td>
                              <td className="px-4 py-3 text-sm font-bold text-neutral-900">{s.name}</td>
                              <td className="px-4 py-3">{s.zone ? <span className="px-2 py-1 bg-neutral-100 text-neutral-600 text-[10px] font-black uppercase rounded-lg">{s.zone}</span> : <span className="text-neutral-300 text-xs">—</span>}</td>
                              <td className="px-4 py-3 text-sm font-black text-right text-neutral-900">{s.orders}</td>
                              <td className="px-4 py-3 text-sm font-black text-right text-neutral-900">₹{Math.round(s.gmv).toLocaleString('en-IN')}</td>
                            </tr>
                          ))}
                          {salesPerf.length === 0 && <tr><td colSpan={5} className="px-4 py-12 text-center text-sm text-neutral-400">No data yet</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* ── Top Products ─────────────────────────────────────────── */}
              {activeTab === 'products' && (
                <div className="space-y-5 max-w-4xl">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-6">
                    <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900 mb-5">Top 10 Products by Units Sold</h3>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={topProducts} layout="vertical" margin={{ left: 0, right: 16, top: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis type="number" tick={{ fontSize: 10 }} />
                        <YAxis type="category" dataKey="name" tick={{ fontSize: 9, fontWeight: 700 }} width={130} />
                        <Tooltip />
                        <Bar dataKey="units" fill="#171717" radius={[0, 6, 6, 0]} name="Units" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
                    <div className="px-5 py-4 border-b border-neutral-100">
                      <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900">Product Revenue Table</h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[380px]">
                        <thead>
                          <tr className="border-b border-neutral-100">
                            {['#', 'Product', 'Units', 'Revenue'].map((h, i) => (
                              <th key={h} className={`px-4 py-3 text-[10px] font-black uppercase tracking-widest text-neutral-400 ${i >= 2 ? 'text-right' : 'text-left'}`}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-50">
                          {topProducts.map((p, i) => (
                            <tr key={p.name} className="hover:bg-neutral-50 transition-colors">
                              <td className="px-4 py-3 text-xs font-black text-neutral-400">#{i+1}</td>
                              <td className="px-4 py-3 text-sm font-bold text-neutral-900">{p.name}</td>
                              <td className="px-4 py-3 text-sm font-black text-right text-neutral-900">{p.units}</td>
                              <td className="px-4 py-3 text-sm font-black text-right text-neutral-900">₹{Math.round(p.revenue).toLocaleString('en-IN')}</td>
                            </tr>
                          ))}
                          {topProducts.length === 0 && <tr><td colSpan={4} className="px-4 py-12 text-center text-sm text-neutral-400">No data yet</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* ── Top Distributors ─────────────────────────────────────── */}
              {activeTab === 'distributors' && (
                <div className="space-y-5 max-w-4xl">
                  <div className="bg-white rounded-2xl border border-neutral-200 p-6">
                    <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900 mb-5">Top 10 Distributors by GMV (This Month)</h3>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={topDist} layout="vertical" margin={{ left: 0, right: 16, top: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={v => `₹${(v/1000).toFixed(0)}k`} />
                        <YAxis type="category" dataKey="name" tick={{ fontSize: 9, fontWeight: 700 }} width={120} />
                        <Tooltip formatter={v => [`₹${Math.round(v).toLocaleString('en-IN')}`, 'GMV']} />
                        <Bar dataKey="gmv" fill="#171717" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
                    <div className="px-5 py-4 border-b border-neutral-100">
                      <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900">Distributor Table</h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[360px]">
                        <thead>
                          <tr className="border-b border-neutral-100">
                            {['#', 'Distributor', 'Orders', 'GMV'].map((h, i) => (
                              <th key={h} className={`px-4 py-3 text-[10px] font-black uppercase tracking-widest text-neutral-400 ${i >= 2 ? 'text-right' : 'text-left'}`}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-50">
                          {topDist.map((d, i) => (
                            <tr key={d.name} className="hover:bg-neutral-50 transition-colors">
                              <td className="px-4 py-3 text-xs font-black text-neutral-400">#{i+1}</td>
                              <td className="px-4 py-3 text-sm font-bold text-neutral-900">{d.name}</td>
                              <td className="px-4 py-3 text-sm font-black text-right text-neutral-900">{d.orders}</td>
                              <td className="px-4 py-3 text-sm font-black text-right text-neutral-900">₹{Math.round(d.gmv).toLocaleString('en-IN')}</td>
                            </tr>
                          ))}
                          {topDist.length === 0 && <tr><td colSpan={4} className="px-4 py-12 text-center text-sm text-neutral-400">No data yet</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* ── Reject modal ────────────────────────────────────────────────── */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm px-4">
          <div className="bg-white rounded-2xl border border-neutral-200 p-6 w-full max-w-sm shadow-2xl space-y-4">
            <h3 className="text-base font-black text-neutral-900">Reject Price Request</h3>
            <input type="text" value={rejectReason} onChange={e => setRejectReason(e.target.value)}
              placeholder="Reason for rejection (optional)"
              className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 bg-neutral-50 text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-red-400" />
            <div className="flex gap-3">
              <button onClick={() => handleReject(showRejectModal)} disabled={decidingId === showRejectModal}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-50 transition-colors">
                {decidingId === showRejectModal
                  ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  : <><XCircle className="w-4 h-4" /> Confirm Reject</>}
              </button>
              <button onClick={() => { setShowRejectModal(null); setRejectReason(''); }}
                className="px-4 py-2.5 rounded-xl border border-neutral-200 text-neutral-500 text-xs font-bold hover:bg-neutral-50">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
