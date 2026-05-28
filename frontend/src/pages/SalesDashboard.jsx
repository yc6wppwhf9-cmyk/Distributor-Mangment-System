import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle, Clock, Package, TrendingUp, Search,
  RefreshCw, X, Inbox, Truck, LogOut, AlertCircle,
  IndianRupee, Tag, BarChart2, Menu, ClipboardList,
  Boxes, Download, Share2, Eye, ChevronLeft, ChevronRight, Image,
} from 'lucide-react';
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer
} from 'recharts';
import api, { getImgUrl } from '@/utils/api';
import { getUser, logout } from '../utils/auth';
import { useNavigate } from 'react-router-dom';

const STATUS_CONFIG = {
  processing: { label: 'Processing', pill: 'bg-amber-100 text-amber-700',  dot: 'bg-amber-400',  icon: Clock        },
  confirmed:  { label: 'Confirmed',  pill: 'bg-blue-100 text-blue-700',    dot: 'bg-blue-500',   icon: CheckCircle  },
  shipped:    { label: 'Shipped',    pill: 'bg-violet-100 text-violet-700', dot: 'bg-violet-500', icon: Truck        },
  cancelled:  { label: 'Cancelled',  pill: 'bg-red-100 text-red-600',       dot: 'bg-red-500',    icon: AlertCircle  },
};

const NAV_ITEMS = ['processing', 'confirmed', 'shipped', 'cancelled', 'all', 'analytics'];

const COLOR_HEX_MAP = {
  'PINK': '#F472B6', 'TURQUOISE BLUE': '#2DD4BF', 'RED': '#EF4444',
  'DARK GREY': '#575660', 'NAVY BLUE': '#1f214c', 'ROYAL BLUE': '#1D4ED8', 'YELLOW': '#FACC15',
  'BLACK': '#141420', 'DARK GREEN': '#184836', 'MINT GREEN': '#6EE7B7', 'LIGHT PINK': '#FBCFE8',
  'LAVENDER': '#A78BFA', 'BEIGE': '#F5F5DC', 'ARCTIC BLUE': '#93C5FD', 'SKY BLUE': '#7DD3FC',
  'BLUSH PINK': '#F9A8D4', 'NEON ORANGE': '#FF5F1F', 'NEON GREEN': '#39FF14',
  'LIGHT GREY': '#D1D5DB', 'PLUM': '#8E4585', 'MAROON': '#800000', 'BROWN': '#A52A2A',
  'GREY': '#6B7280', 'WHITE': '#FFFFFF', 'OLIVE': '#808000', 'ORANGE': '#FB923C', 'PURPLE': '#7E22CE',
  'CREAM': '#FFFDD0',
};
const getColorHex = (name) => {
  if (!name) return '#94A3B8';
  const upper = name.trim().toUpperCase();
  return COLOR_HEX_MAP[upper] || '#94A3B8';
};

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

  // Inventory state
  const [inventoryData, setInventoryData] = useState([]);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryFilter, setInventoryFilter] = useState('all'); // all, in-stock, low, out
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [sharingImage, setSharingImage] = useState(null);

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

  // Inventory data fetch
  const fetchInventory = useCallback(async () => {
    setInventoryLoading(true);
    try {
      const res = await api.get('/products', { params: { include_out_of_stock: true } });
      setInventoryData(res.data || []);
    } catch { toast.error('Failed to load inventory'); }
    finally { setInventoryLoading(false); }
  }, []);

  useEffect(() => {
    if (activeStatus === 'inventory' && inventoryData.length === 0) fetchInventory();
  }, [activeStatus, fetchInventory, inventoryData.length]);

  const filteredInventory = useMemo(() => {
    let result = [...inventoryData];
    if (inventorySearch.trim()) {
      const q = inventorySearch.toLowerCase();
      result = result.filter(p =>
        p.name?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q) ||
        p.sub_category?.toLowerCase().includes(q)
      );
    }
    if (inventoryFilter === 'in-stock') result = result.filter(p => p.stock > 20);
    if (inventoryFilter === 'low') result = result.filter(p => p.stock > 0 && p.stock <= 20);
    if (inventoryFilter === 'out') result = result.filter(p => p.stock === 0);
    return result;
  }, [inventoryData, inventorySearch, inventoryFilter]);

  const inventoryCounts = useMemo(() => {
    const inStock = inventoryData.filter(p => p.stock > 20).length;
    const low = inventoryData.filter(p => p.stock > 0 && p.stock <= 20).length;
    const out = inventoryData.filter(p => p.stock === 0).length;
    return { inStock, low, out, total: inventoryData.length };
  }, [inventoryData]);

  const shareImage = async (imageUrl, productName) => {
    setSharingImage(imageUrl);
    try {
      const response = await fetch(getImgUrl(imageUrl, 1200));
      const blob = await response.blob();
      const ext = blob.type?.split('/')[1] || 'jpg';
      const file = new File([blob], `${productName.replace(/[^a-zA-Z0-9]/g, '_')}.${ext}`, { type: blob.type });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: productName,
          text: `Check out ${productName} from Priority Bags`,
          files: [file],
        });
      } else {
        downloadImage(imageUrl, productName);
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        toast.error('Share failed, downloading instead...');
        downloadImage(imageUrl, productName);
      }
    } finally { setSharingImage(null); }
  };

  const downloadImage = async (imageUrl, productName) => {
    try {
      const response = await fetch(getImgUrl(imageUrl, 1200));
      const blob = await response.blob();
      const ext = blob.type?.split('/')[1] || 'jpg';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${productName.replace(/[^a-zA-Z0-9]/g, '_')}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success('Image downloaded');
    } catch { toast.error('Failed to download image'); }
  };

  const viewLabel = activeStatus === 'analytics' ? 'Analytics'
    : activeStatus === 'inventory' ? 'Inventory'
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
          {/* Prominent Inventory Tab */}
          <button
            onClick={() => { setActive('inventory'); setSelected(null); setSelectedProduct(null); setSidebarOpen(false); }}
            className={`w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-bold transition-all mb-4 border ${
              activeStatus === 'inventory' 
                ? 'bg-white text-neutral-900 border-white shadow-sm' 
                : 'bg-neutral-800 text-white border-neutral-700 hover:bg-neutral-700 hover:border-neutral-600'
            }`}
          >
            <span className="flex items-center gap-3">
              <Boxes className={`w-5 h-5 flex-shrink-0 ${activeStatus === 'inventory' ? 'text-neutral-900' : 'text-green-400'}`} />
              Live Inventory
            </span>
            {activeStatus !== 'inventory' && (
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
              </span>
            )}
          </button>

          <p className="text-[10px] font-black uppercase tracking-widest text-neutral-500 px-4 mb-2">Orders & Analytics</p>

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
                onClick={() => { setActive(s); setSelected(null); setSelectedProduct(null); setSidebarOpen(false); }}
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
            {activeStatus !== 'analytics' && activeStatus !== 'inventory' && (
              <p className="text-[10px] text-neutral-400 font-medium">{orders.length} order{orders.length !== 1 ? 's' : ''}</p>
            )}
            {activeStatus === 'inventory' && (
              <p className="text-[10px] text-neutral-400 font-medium">{filteredInventory.length} of {inventoryData.length} products</p>
            )}
          </div>
          {activeStatus === 'inventory' ? (
            <div className="ml-auto flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
                <input
                  value={inventorySearch}
                  onChange={e => setInventorySearch(e.target.value)}
                  placeholder="Search products..."
                  className="pl-8 pr-3 py-2 rounded-xl border border-neutral-200 bg-neutral-50 text-xs text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-500 w-36 sm:w-52"
                />
              </div>
              <button onClick={fetchInventory} className="p-2 rounded-xl border border-neutral-200 text-neutral-500 hover:text-neutral-900 transition-colors" title="Refresh">
                <RefreshCw className={`w-3.5 h-3.5 ${inventoryLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          ) : activeStatus !== 'analytics' && (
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

          {/* Order list / Analytics / Inventory */}
          <div className={`flex-1 overflow-y-auto ${selected && activeStatus !== 'analytics' && activeStatus !== 'inventory' ? 'hidden md:block' : ''}`}>

            {/* ── Inventory View ──────────────────────────────────────────── */}
            {activeStatus === 'inventory' ? (
              <div className="p-4 md:p-6">
                {/* Filter chips */}
                <div className="flex flex-wrap gap-2 mb-5">
                  {[
                    { value: 'all', label: 'All', count: inventoryCounts.total },
                    { value: 'in-stock', label: 'In Stock', count: inventoryCounts.inStock, color: 'text-green-600' },
                    { value: 'low', label: 'Low Stock', count: inventoryCounts.low, color: 'text-amber-500' },
                    { value: 'out', label: 'Out of Stock', count: inventoryCounts.out, color: 'text-red-500' },
                  ].map(f => (
                    <button
                      key={f.value}
                      onClick={() => setInventoryFilter(f.value)}
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest border transition-all ${
                        inventoryFilter === f.value
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-white text-neutral-500 border-neutral-200 hover:border-neutral-400'
                      }`}
                    >
                      {f.label}
                      <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${
                        inventoryFilter === f.value ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-600'
                      }`}>{f.count}</span>
                    </button>
                  ))}
                </div>

                {inventoryLoading && inventoryData.length === 0 ? (
                  <div className="flex justify-center py-24">
                    <div className="w-8 h-8 border-4 border-neutral-200 border-t-neutral-900 rounded-full animate-spin" />
                  </div>
                ) : filteredInventory.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-24 text-center">
                    <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center mb-4 shadow-sm">
                      <Boxes className="w-7 h-7 text-neutral-300" />
                    </div>
                    <p className="text-sm font-bold text-neutral-400">No products found</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                    {filteredInventory.map(product => {
                      const level = product.stock === 0 ? 'out' : product.stock <= 20 ? 'low' : 'ok';
                      const hasImages = product.images && product.images.length > 0;
                      return (
                        <div
                          key={product.id}
                          onClick={() => { setSelectedProduct(product); setActiveImageIdx(0); }}
                          className="bg-white rounded-2xl border border-neutral-200 overflow-hidden cursor-pointer hover:shadow-lg hover:border-neutral-300 transition-all group"
                        >
                          {/* Image */}
                          <div className="relative aspect-square bg-neutral-50 flex items-center justify-center overflow-hidden">
                            {hasImages ? (
                              <img
                                src={getImgUrl(product.images[0], 400)}
                                alt={product.name}
                                loading="lazy"
                                className="w-[85%] h-[85%] object-contain mix-blend-multiply transition-transform duration-500 group-hover:scale-105"
                                onError={e => { e.target.src = 'https://via.placeholder.com/400x400?text=No+Image'; }}
                              />
                            ) : (
                              <Image className="w-10 h-10 text-neutral-300" />
                            )}
                            {/* Stock badge */}
                            <div className={`absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wide ${
                              level === 'out' ? 'bg-red-500 text-white'
                              : level === 'low' ? 'bg-amber-400 text-white'
                              : 'bg-green-500 text-white'
                            }`}>
                              {product.stock} pcs
                            </div>
                            {/* Share quick action */}
                            {hasImages && (
                              <button
                                onClick={e => { e.stopPropagation(); shareImage(product.images[0], product.name); }}
                                className="absolute bottom-2 right-2 bg-neutral-900 text-white rounded-full w-9 h-9 flex items-center justify-center shadow-md opacity-0 group-hover:opacity-100 transition-all duration-200 hover:bg-neutral-700"
                                title="Share image"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          {/* Info — NO PRICE */}
                          <div className="p-3">
                            <p className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.15em] mb-0.5">{product.sub_category || product.category}</p>
                            <p className="text-xs font-black text-neutral-900 leading-snug line-clamp-2 mb-2">{product.name}</p>
                            {/* Color dots */}
                            {product.colors && product.colors.length > 0 && (
                              <div className="flex items-center gap-1 flex-wrap">
                                {product.colors.slice(0, 6).map((c, i) => (
                                  <div
                                    key={i}
                                    title={`${c.name || 'Color'}: ${c.stock ?? '?'} pcs`}
                                    className="w-4 h-4 rounded-full border border-neutral-200 flex-shrink-0"
                                    style={{ backgroundColor: getColorHex(c.name) }}
                                  />
                                ))}
                                {product.colors.length > 6 && (
                                  <span className="text-[9px] font-bold text-neutral-400">+{product.colors.length - 6}</span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

            ) : activeStatus === 'analytics' ? (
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

      {/* ── Product Detail / Share Modal ────────────────────────────────── */}
      {selectedProduct && (
        <>
          <div className="fixed inset-0 bg-black/50 z-50 backdrop-blur-sm" onClick={() => setSelectedProduct(null)} />
          <div className="fixed inset-y-0 right-0 w-full sm:w-[480px] bg-white z-50 shadow-2xl flex flex-col font-['Outfit'] overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-100 bg-neutral-50 shrink-0">
              <div className="min-w-0">
                <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest">Product Images</p>
                <h2 className="text-sm font-black text-neutral-900 truncate">{selectedProduct.name}</h2>
              </div>
              <button onClick={() => setSelectedProduct(null)} className="p-1.5 hover:bg-neutral-200 rounded-lg transition-colors">
                <X className="w-4 h-4 text-neutral-500" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              {/* Image gallery */}
              {selectedProduct.images && selectedProduct.images.length > 0 ? (
                <div className="p-5">
                  {/* Main image */}
                  <div className="relative bg-neutral-50 rounded-2xl overflow-hidden mb-3 aspect-square flex items-center justify-center">
                    <img
                      src={getImgUrl(selectedProduct.images[activeImageIdx], 800)}
                      alt={`${selectedProduct.name} - ${activeImageIdx + 1}`}
                      className="w-[90%] h-[90%] object-contain mix-blend-multiply"
                      onError={e => { e.target.src = 'https://via.placeholder.com/600x600?text=No+Image'; }}
                    />
                    {/* Nav arrows */}
                    {selectedProduct.images.length > 1 && (
                      <>
                        <button
                          onClick={() => setActiveImageIdx(i => i > 0 ? i - 1 : selectedProduct.images.length - 1)}
                          className="absolute left-2 top-1/2 -translate-y-1/2 bg-white/90 hover:bg-white rounded-full w-8 h-8 flex items-center justify-center shadow transition-colors"
                        >
                          <ChevronLeft className="w-4 h-4 text-neutral-700" />
                        </button>
                        <button
                          onClick={() => setActiveImageIdx(i => i < selectedProduct.images.length - 1 ? i + 1 : 0)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 bg-white/90 hover:bg-white rounded-full w-8 h-8 flex items-center justify-center shadow transition-colors"
                        >
                          <ChevronRight className="w-4 h-4 text-neutral-700" />
                        </button>
                      </>
                    )}
                    {/* Image counter */}
                    <span className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-black/60 text-white text-[10px] font-bold px-2.5 py-1 rounded-full">
                      {activeImageIdx + 1} / {selectedProduct.images.length}
                    </span>
                  </div>

                  {/* Thumbnail strip */}
                  {selectedProduct.images.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide mb-4">
                      {selectedProduct.images.map((img, idx) => (
                        <button
                          key={idx}
                          onClick={() => setActiveImageIdx(idx)}
                          className={`flex-shrink-0 w-14 h-14 rounded-xl overflow-hidden border-2 transition-all ${
                            idx === activeImageIdx ? 'border-neutral-900' : 'border-neutral-200 hover:border-neutral-400'
                          }`}
                        >
                          <img
                            src={getImgUrl(img, 100)}
                            alt={`thumb-${idx}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Share / Download for current image */}
                  <div className="flex gap-2 mb-5">
                    <button
                      onClick={() => shareImage(selectedProduct.images[activeImageIdx], selectedProduct.name)}
                      disabled={sharingImage === selectedProduct.images[activeImageIdx]}
                      className="flex-1 flex items-center justify-center gap-2 py-3 bg-neutral-900 hover:bg-neutral-700 text-white font-black text-[10px] uppercase tracking-widest rounded-xl transition-colors disabled:opacity-50"
                    >
                      {sharingImage === selectedProduct.images[activeImageIdx]
                        ? <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : <><Share2 className="w-3.5 h-3.5" /> Share Image</>
                      }
                    </button>
                    <button
                      onClick={() => downloadImage(selectedProduct.images[activeImageIdx], selectedProduct.name)}
                      className="flex items-center justify-center gap-2 px-5 py-3 border border-neutral-200 text-neutral-700 hover:bg-neutral-50 font-black text-[10px] uppercase tracking-widest rounded-xl transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </button>
                  </div>

                  {/* Share all images */}
                  {selectedProduct.images.length > 1 && (
                    <div className="bg-neutral-50 rounded-xl p-4 mb-5">
                      <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-3">All Images ({selectedProduct.images.length})</p>
                      <div className="grid grid-cols-3 gap-2">
                        {selectedProduct.images.map((img, idx) => (
                          <div key={idx} className="relative group/img rounded-xl overflow-hidden aspect-square bg-white border border-neutral-200">
                            <img
                              src={getImgUrl(img, 200)}
                              alt={`${selectedProduct.name}-${idx}`}
                              className="w-full h-full object-contain p-1"
                            />
                            <div className="absolute inset-0 bg-black/0 group-hover/img:bg-black/30 transition-colors flex items-center justify-center gap-1.5 opacity-0 group-hover/img:opacity-100">
                              <button
                                onClick={() => shareImage(img, `${selectedProduct.name}_${idx + 1}`)}
                                className="bg-white rounded-full w-7 h-7 flex items-center justify-center shadow hover:bg-neutral-100 transition-colors"
                                title="Share"
                              >
                                <Share2 className="w-3 h-3 text-neutral-700" />
                              </button>
                              <button
                                onClick={() => downloadImage(img, `${selectedProduct.name}_${idx + 1}`)}
                                className="bg-white rounded-full w-7 h-7 flex items-center justify-center shadow hover:bg-neutral-100 transition-colors"
                                title="Download"
                              >
                                <Download className="w-3 h-3 text-neutral-700" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-24 text-center">
                  <Image className="w-12 h-12 text-neutral-300 mb-3" />
                  <p className="text-sm font-bold text-neutral-400">No images available</p>
                </div>
              )}

              {/* Product info — NO PRICE */}
              <div className="px-5 pb-5 space-y-4">
                <div className="bg-neutral-50 rounded-xl p-4">
                  <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-2">Product Details</p>
                  <p className="text-sm font-black text-neutral-900 mb-1">{selectedProduct.name}</p>
                  <p className="text-xs text-neutral-500">{selectedProduct.category} · {selectedProduct.sub_category}</p>
                  {selectedProduct.description && (
                    <p className="text-xs text-neutral-500 mt-2 leading-relaxed">{selectedProduct.description}</p>
                  )}
                </div>

                {/* Stock by color — NO PRICE */}
                {selectedProduct.colors && selectedProduct.colors.length > 0 && (
                  <div className="bg-neutral-50 rounded-xl p-4">
                    <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-3">Stock by Color</p>
                    <div className="space-y-2">
                      {selectedProduct.colors.map((c, i) => {
                        const lvl = (c.stock ?? 0) === 0 ? 'out' : (c.stock ?? 0) <= 20 ? 'low' : 'ok';
                        return (
                          <div key={i} className="flex items-center gap-3">
                            <div
                              className="w-5 h-5 rounded-full border border-neutral-200 flex-shrink-0"
                              style={{ backgroundColor: getColorHex(c.name) }}
                            />
                            <span className="text-xs font-bold text-neutral-700 flex-1 truncate">{c.name || 'Color'}</span>
                            <span className={`text-xs font-black ${
                              lvl === 'out' ? 'text-red-500' : lvl === 'low' ? 'text-amber-500' : 'text-green-600'
                            }`}>
                              {c.stock ?? 0}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex justify-between items-center mt-3 pt-3 border-t border-neutral-200">
                      <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">Total Stock</span>
                      <span className={`text-sm font-black ${
                        selectedProduct.stock === 0 ? 'text-red-500' : selectedProduct.stock <= 20 ? 'text-amber-500' : 'text-green-600'
                      }`}>{selectedProduct.stock}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
