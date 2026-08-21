import React, { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import {
  Package, Search, ChevronRight, X, RefreshCw, Truck, Printer,
  CheckSquare, Square, SlidersHorizontal, FileText, ImageIcon,
  Upload, Pencil, MessageSquare, ClipboardList, Calendar, ChevronDown,
  LayoutDashboard, Boxes, LogOut, Sun, Moon, Menu, Bell, ChevronLeft, ZoomIn, Share2, Link2, Download
} from 'lucide-react';
import api from '@/utils/api';
import { logout, getUser } from '@/utils/auth';
import { useNavigate } from 'react-router-dom';

const STATUS_TABS = [
  { label: 'New Orders', value: 'processing' },
  { label: 'Confirmed',  value: 'confirmed' },
  { label: 'Shipped',    value: 'shipped'   },
  { label: 'All',        value: 'all'        },
  { label: 'Cancelled',  value: 'cancelled'  },
];

const STATUS_STYLES = {
  processing: { bg: 'bg-yellow-50',  text: 'text-yellow-700', dot: 'bg-yellow-400', pill: 'bg-yellow-100 text-yellow-700' },
  confirmed:  { bg: 'bg-blue-50',   text: 'text-blue-700',   dot: 'bg-blue-500',   pill: 'bg-blue-100 text-blue-700'   },
  shipped:    { bg: 'bg-green-50',  text: 'text-green-700',  dot: 'bg-green-500',  pill: 'bg-green-100 text-green-700' },
  cancelled:  { bg: 'bg-red-50',    text: 'text-red-600',    dot: 'bg-red-500',    pill: 'bg-red-100 text-red-600'     },
};

const StatusBadge = ({ status }) => {
  const s = STATUS_STYLES[status] || STATUS_STYLES.processing;
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-widest ${s.pill}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {status}
    </span>
  );
};

const FileDropZone = ({ file, onFile, accept = 'image/*,.pdf' }) => {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);
  const handleDrop = (e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); };
  return (
    <div
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      onClick={() => inputRef.current?.click()}
      className={`relative border-2 border-dashed rounded-2xl p-5 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all min-h-[120px]
        ${dragging ? 'border-neutral-900 bg-neutral-50' : 'border-neutral-200 hover:border-neutral-400'}`}
    >
      <input ref={inputRef} type="file" accept={accept} className="hidden" onChange={e => e.target.files[0] && onFile(e.target.files[0])} />
      {file ? (
        <>
          {file.type?.startsWith('image/')
            ? <img src={URL.createObjectURL(file)} alt="preview" className="max-h-28 rounded-xl object-contain" />
            : <div className="flex items-center gap-2 text-sm font-bold text-neutral-700"><FileText className="w-5 h-5 text-red-500" />{file.name}</div>
          }
          <button type="button" onClick={e => { e.stopPropagation(); onFile(null); }} className="absolute top-2 right-2 p-1 bg-white rounded-full shadow text-neutral-400 hover:text-red-500">
            <X className="w-3.5 h-3.5" />
          </button>
        </>
      ) : (
        <>
          <Upload className="w-6 h-6 text-neutral-400" />
          <p className="text-xs font-bold text-neutral-500">Drop LR document here or <span className="text-neutral-900 underline">browse</span></p>
          <p className="text-[10px] text-neutral-400">PDF or Image (JPG, PNG)</p>
        </>
      )}
    </div>
  );
};

const printPackingSlip = (order) => {
  const html = `<!DOCTYPE html><html><head>
    <title>Packing Slip – #${order.order_number}</title>
    <style>
      *{margin:0;padding:0;box-sizing:border-box}body{font-family:Arial,sans-serif;font-size:13px;padding:24px}
      h1{font-size:20px;font-weight:900;text-transform:uppercase;letter-spacing:2px;margin-bottom:4px}
      .sub{font-size:10px;text-transform:uppercase;letter-spacing:2px;color:#666;margin-bottom:20px}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:20px}
      .box{border:1px solid #ddd;border-radius:8px;padding:14px}.box-label{font-size:9px;font-weight:900;text-transform:uppercase;letter-spacing:2px;color:#999;margin-bottom:6px}
      .box-value{font-weight:700}table{width:100%;border-collapse:collapse;margin-top:8px}
      th{text-align:left;font-size:9px;text-transform:uppercase;letter-spacing:1px;color:#666;padding:8px 6px;border-bottom:2px solid #000}
      td{padding:8px 6px;border-bottom:1px solid #eee;font-size:12px}
      .total{font-weight:900;font-size:14px;text-align:right;padding-top:12px;border-top:2px solid #000;margin-top:4px}
      .footer{margin-top:24px;font-size:10px;color:#999;text-align:center;border-top:1px solid #eee;padding-top:12px}
    </style></head><body>
    <h1>Priority Bags</h1>
    <div class="sub">Packing Slip · Order #${order.order_number}</div>
    <div class="grid">
      <div class="box"><div class="box-label">Distributor</div><div class="box-value">${order.user_name}</div><div style="color:#666;font-size:11px;margin-top:2px">${order.user_email}</div></div>
      <div class="box"><div class="box-label">Ship To</div><div class="box-value">${order.shipping_address?.name || order.user_name}</div>
        <div style="color:#666;font-size:11px;margin-top:2px">${order.shipping_address?.address || ''}<br/>${order.shipping_address?.city || ''}, ${order.shipping_address?.state || ''} – ${order.shipping_address?.pincode || ''}<br/>${order.shipping_address?.phone ? '+91 ' + order.shipping_address.phone : ''}</div>
      </div>
    </div>
    ${order.lr_no ? `<div class="box" style="margin-bottom:16px"><div class="box-label">LR Number</div><div class="box-value">${order.lr_no}</div></div>` : ''}
    <table>
      <tr><th>#</th><th>Product</th><th>Colour</th><th style="text-align:right">Qty</th><th style="text-align:right">Rate</th><th style="text-align:right">Amount</th></tr>
      ${(order.items || []).map((item, i) => `<tr><td style="color:#999">${i+1}</td><td>${item.product_name||'Product'}</td><td>${item.color||'—'}</td><td style="text-align:right;font-weight:700">${item.quantity}</td><td style="text-align:right">₹${Math.round(item.price).toLocaleString('en-IN')}</td><td style="text-align:right;font-weight:700">₹${Math.round(item.price*item.quantity).toLocaleString('en-IN')}</td></tr>`).join('')}
    </table>
    <div class="total">Total: ₹${Math.round(order.total_amount).toLocaleString('en-IN')}</div>
    ${order.warehouse_notes ? `<div style="margin-top:16px;font-size:11px;color:#666"><b>Notes:</b> ${order.warehouse_notes}</div>` : ''}
    <div class="footer">Printed on ${new Date().toLocaleString('en-IN')} · Priority Bags Distributor Portal</div>
    </body></html>`;
  const w = window.open('', '_blank', 'width=700,height=900');
  w.document.write(html); w.document.close();
  setTimeout(() => { w.print(); }, 400);
};

const colorSwatchBg = (c) => {
  if (!c) return '#e5e5e5';
  if (c.hex && typeof c.hex === 'string' && c.hex.includes('gradient')) return c.hex;
  return c.hex || '#e5e5e5';
};

const timeAgo = (iso) => {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
};

const NotificationBell = ({ innerRef, notifications, unreadCount, open, setOpen, onItemClick, onMarkAll, dark }) => (
  <div className="relative" ref={innerRef}>
    <button
      onClick={() => setOpen(o => !o)}
      className={`relative p-2 rounded-xl transition-colors ${dark ? 'hover:bg-neutral-800 text-neutral-300' : 'hover:bg-neutral-100 text-neutral-600'}`}
      aria-label="Notifications"
    >
      <Bell className="w-5 h-5" />
      {unreadCount > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-red-500 text-white text-[10px] font-black">
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
    </button>
    {open && (
      <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border border-neutral-200 z-[60] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-100">
          <span className="text-xs font-black uppercase tracking-widest text-neutral-900">Notifications</span>
          {unreadCount > 0 && (
            <button onClick={onMarkAll} className="text-[10px] font-bold text-blue-600 hover:text-blue-500 uppercase tracking-widest">Mark all read</button>
          )}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-neutral-400 font-medium">No notifications yet</div>
          ) : (
            notifications.map(n => (
              <button
                key={n.id}
                onClick={() => onItemClick(n)}
                className={`w-full text-left px-4 py-3 border-b border-neutral-50 last:border-0 hover:bg-neutral-50 transition-colors ${n.read ? '' : 'bg-blue-50/60'}`}
              >
                <div className="flex items-start gap-2">
                  {!n.read && <span className="mt-1.5 w-2 h-2 rounded-full bg-blue-500 flex-shrink-0" />}
                  <div className={`min-w-0 flex-1 ${n.read ? 'pl-4' : ''}`}>
                    <p className="text-xs font-black text-neutral-900 truncate">{n.title}</p>
                    <p className="text-[11px] text-neutral-500 leading-snug mt-0.5 line-clamp-2">{n.message}</p>
                    <p className="text-[10px] text-neutral-400 mt-1">{timeAgo(n.created_at)}</p>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    )}
  </div>
);

const WarehouseDashboard = () => {
  const [orders, setOrders]               = useState([]);
  const [loading, setLoading]             = useState(true);
  const [activeTab, setActiveTab]         = useState('processing');
  const [search, setSearch]               = useState('');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [shipDialog, setShipDialog]       = useState({ open: false, orders: [] });
  const [shipForm, setShipForm]           = useState({ lr_no: '', notes: '', file: null });
  const [shipping, setShipping]           = useState(false);
  const [selectedIds, setSelectedIds]     = useState(new Set());
  const [sortOrder, setSortOrder]         = useState('oldest');
  const [showFilters, setShowFilters]     = useState(false);
  const [dateFilter, setDateFilter]       = useState({ from: '', to: '' });
  const [editingNotes, setEditingNotes]   = useState(false);
  const [notesText, setNotesText]         = useState('');
  const [savingNotes, setSavingNotes]     = useState(false);
  const [editItemDialog, setEditItemDialog] = useState({ open: false, order: null, item: null });
  const [editItemForm, setEditItemForm]   = useState({ quantity: 0, remark: '' });
  const [savingItem, setSavingItem]       = useState(false);
  const [view, setView]                   = useState('orders');
  const [stockData, setStockData]         = useState([]);
  const [stockLoading, setStockLoading]   = useState(false);
  const [stockSearch, setStockSearch]     = useState('');
  const [stockRefreshedAt, setStockRefreshedAt] = useState(null);
  const [sidebarOpen, setSidebarOpen]     = useState(false);
  const [notifications, setNotifications]  = useState([]);
  const [showNotifs, setShowNotifs]        = useState(false);
  const notifRef = useRef(null);
  const notifRefDesktop = useRef(null);
  const [imgPreview, setImgPreview] = useState({ open: false, images: [], index: 0, name: '' });

  const openImagePreview = (product, startIndex = 0) => {
    const imgs = Array.isArray(product?.images) ? product.images.filter(Boolean) : [];
    if (imgs.length === 0) return;
    setImgPreview({ open: true, images: imgs, index: startIndex, name: product.name || 'Product' });
  };
  const closeImagePreview = () => setImgPreview(p => ({ ...p, open: false }));

  // Share a product image with a distributor (native share sheet → WhatsApp etc.,
  // with a copy-link fallback on desktop).
  const shareImage = async (url, name) => {
    if (!url) return;
    const text = `${name || 'Product'} — Priority Bags`;
    if (navigator.share) {
      try {
        // Try sharing the actual image file first (best on mobile / WhatsApp)
        try {
          const resp = await fetch(url);
          const blob = await resp.blob();
          const file = new File([blob], `${(name || 'product').replace(/[^\w]+/g, '_')}.jpg`, { type: blob.type || 'image/jpeg' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: name, text });
            return;
          }
        } catch { /* fall through to URL share */ }
        await navigator.share({ title: name, text: `${text}\n${url}`, url });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return; // user cancelled
      }
    }
    // Desktop fallback: copy the link
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Image link copied — paste it to the distributor');
    } catch {
      window.open(url, '_blank');
    }
  };

  const shareOnWhatsApp = (url, name) => {
    if (!url) return;
    const msg = encodeURIComponent(`${name || 'Product'} — Priority Bags\n${url}`);
    window.open(`https://wa.me/?text=${msg}`, '_blank');
  };

  const copyImageLink = async (url) => {
    if (!url) return;
    try { await navigator.clipboard.writeText(url); toast.success('Image link copied'); }
    catch { window.open(url, '_blank'); }
  };
  const stepImagePreview = (dir) => setImgPreview(p => {
    if (!p.images.length) return p;
    const n = (p.index + dir + p.images.length) % p.images.length;
    return { ...p, index: n };
  });

  const user = getUser();
  const navigate = useNavigate();

  const unreadCount = notifications.filter(n => !n.read).length;

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await api.get('/notifications', { params: { limit: 50 } });
      setNotifications(res.data || []);
    } catch { /* non-critical */ }
  }, []);

  // Poll notifications every 30s so warehouse users see new orders promptly
  useEffect(() => {
    fetchNotifications();
    const iv = setInterval(fetchNotifications, 30000);
    return () => clearInterval(iv);
  }, [fetchNotifications]);

  // Close the notifications panel on outside click
  useEffect(() => {
    if (!showNotifs) return;
    const handler = (e) => {
      const inMobile = notifRef.current && notifRef.current.contains(e.target);
      const inDesktop = notifRefDesktop.current && notifRefDesktop.current.contains(e.target);
      if (!inMobile && !inDesktop) setShowNotifs(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showNotifs]);

  // Keyboard controls for the full-image viewer
  useEffect(() => {
    if (!imgPreview.open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') closeImagePreview();
      else if (e.key === 'ArrowRight') stepImagePreview(1);
      else if (e.key === 'ArrowLeft') stepImagePreview(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [imgPreview.open]);

  const openOrderById = useCallback(async (orderId) => {
    if (!orderId) return;
    const existing = orders.find(o => o.id === orderId);
    if (existing) { setSelectedOrder(existing); return; }
    try {
      const res = await api.get(`/orders/${orderId}`);
      if (res.data) setSelectedOrder(res.data);
    } catch { toast.error('Order not found'); }
  }, [orders]);

  const handleNotifClick = async (n) => {
    if (!n.read) {
      try { await api.post(`/notifications/${n.id}/read`); } catch { /* ignore */ }
      setNotifications(prev => prev.map(x => x.id === n.id ? { ...x, read: true } : x));
    }
    setShowNotifs(false);
    if (n.order_id) { setView('orders'); openOrderById(n.order_id); }
  };

  const markAllNotifsRead = async () => {
    try { await api.post('/notifications/read-all'); } catch { /* ignore */ }
    setNotifications(prev => prev.map(x => ({ ...x, read: true })));
  };

  // Deep-link: open an order directly from an email/WhatsApp link (?order=<id>)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oid = params.get('order');
    if (oid) { setView('orders'); openOrderById(oid); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: 200 };
      if (activeTab !== 'all') params.status = activeTab;
      if (search.trim()) params.search = search.trim();
      if (dateFilter.from) params.from_date = dateFilter.from;
      if (dateFilter.to)   params.to_date   = dateFilter.to;
      const res = await api.get('/orders', { params });
      let data = Array.isArray(res.data) ? res.data : [];
      data = data.slice().sort((a, b) => {
        const d = new Date(a.created_at) - new Date(b.created_at);
        return sortOrder === 'oldest' ? d : -d;
      });
      setOrders(data);
    } catch { toast.error('Failed to load orders'); }
    finally { setLoading(false); }
  }, [activeTab, search, sortOrder, dateFilter]);

  useEffect(() => { if (view === 'orders') fetchOrders(); }, [fetchOrders, view]);

  const fetchStock = useCallback(async () => {
    setStockLoading(true);
    try {
      const res = await api.get('/products?include_out_of_stock=true');
      setStockData(res.data || []);
      setStockRefreshedAt(new Date());
    } catch { toast.error('Failed to load stock'); }
    finally { setStockLoading(false); }
  }, []);

  useEffect(() => {
    fetchStock();
  }, [fetchStock]);

  useEffect(() => {
    if (view === 'stock') {
      const iv = setInterval(fetchStock, 60000);
      return () => clearInterval(iv);
    }
  }, [view, fetchStock]);

  const counts = orders.reduce((acc, o) => { acc[o.status] = (acc[o.status] || 0) + 1; return acc; }, {});

  const confirmedOrders      = orders.filter(o => o.status === 'confirmed');
  const allConfirmedSelected = confirmedOrders.length > 0 && confirmedOrders.every(o => selectedIds.has(o.id));

  const toggleSelect    = (id) => setSelectedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleSelectAll = () => {
    if (allConfirmedSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(confirmedOrders.map(o => o.id)));
  };

  const handleTogglePunch = async (orderId, currentStatus) => {
    try {
      const res = await api.put(`/orders/${orderId}/punch`, { is_punched: !currentStatus });
      toast.success(res.data.message);
      // Update local state
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, is_punched: !currentStatus } : o));
      if (selectedOrder?.id === orderId) {
        setSelectedOrder(prev => ({ ...prev, is_punched: !currentStatus }));
      }
    } catch (err) {
      toast.error('Failed to update punch status');
    }
  };

  const handleConfirm = async (order) => {
    try {
      await api.put(`/orders/${order.id}/status`, null, { params: { status: 'confirmed' } });
      toast.success(`Order #${order.order_number} confirmed`);
      fetchOrders();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to confirm order');
    }
  };

  const openShipDialog = (ordersToShip) => {
    setShipDialog({ open: true, orders: ordersToShip });
    setShipForm({ lr_no: '', notes: '', file: null });
  };

  const handleShipSubmit = async (e) => {
    e.preventDefault();
    if (!shipForm.lr_no.trim()) return toast.error('LR number is required');
    setShipping(true);
    try {
      for (const order of shipDialog.orders) {
        const fd = new FormData();
        fd.append('lr_no', shipForm.lr_no.trim());
        if (shipForm.notes.trim()) fd.append('notes', shipForm.notes.trim());
        if (shipForm.file) fd.append('file', shipForm.file);
        await api.post(`/orders/${order.id}/ship`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      }
      toast.success('Dispatched successfully');
      setShipDialog({ open: false, orders: [] });
      setSelectedIds(new Set());
      fetchOrders();
    } catch (err) { toast.error(err.response?.data?.detail || 'Failed to ship'); }
    finally { setShipping(false); }
  };

  const saveNotes = async () => {
    if (!selectedOrder) return;
    setSavingNotes(true);
    try {
      await api.put(`/orders/${selectedOrder.id}/notes`, { notes: notesText });
      toast.success('Notes saved');
      setEditingNotes(false);
      setSelectedOrder(prev => ({ ...prev, warehouse_notes: notesText }));
    } catch { toast.error('Failed to save notes'); }
    finally { setSavingNotes(false); }
  };

  const openEditItem = (order, item) => { setEditItemForm({ quantity: item.quantity, remark: '' }); setEditItemDialog({ open: true, order, item }); };

  const saveItemQty = async (e) => {
    e.preventDefault();
    const { order, item } = editItemDialog;
    setSavingItem(true);
    try {
      await api.put(`/orders/${order.id}/items/quantity`, { product_id: item.product_id, color: item.color, quantity: Number(editItemForm.quantity), remark: editItemForm.remark.trim() || undefined });
      toast.success('Quantity updated');
      setEditItemDialog({ open: false, order: null, item: null });
      const refreshed = await api.get(`/orders/${order.id}`);
      setSelectedOrder(refreshed.data);
      fetchOrders();
    } catch (err) { toast.error(err.response?.data?.detail || 'Failed'); }
    finally { setSavingItem(false); }
  };

  const filteredStock = stockData.filter(p =>
    !stockSearch.trim() ||
    p.name?.toLowerCase().includes(stockSearch.toLowerCase()) ||
    p.category?.toLowerCase().includes(stockSearch.toLowerCase())
  );

  const NAV = [
    { id: 'orders', label: 'Orders',     icon: ClipboardList },
    { id: 'stock',  label: 'Live Stock', icon: Boxes,  pulse: true },
  ];

  const STAT_CHIPS = [
    { key: 'processing', label: 'New Orders', color: 'text-yellow-600', bg: 'bg-yellow-50', border: 'border-yellow-100' },
    { key: 'confirmed', label: 'Confirmed', color: 'text-blue-600',  bg: 'bg-blue-50',  border: 'border-blue-100'  },
    { key: 'shipped',   label: 'Shipped',   color: 'text-green-600', bg: 'bg-green-50', border: 'border-green-100' },
    { key: 'cancelled', label: 'Cancelled', color: 'text-red-500',   bg: 'bg-red-50',   border: 'border-red-100'   },
  ];

  return (
    <div className="flex h-screen bg-neutral-100 font-['Outfit'] overflow-hidden">

      {/* ── Mobile overlay ───────────────────────────────────────────────── */}
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/40 z-30 md:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* ── Sidebar ──────────────────────────────────────────────────────── */}
      <aside className={`
        fixed md:static inset-y-0 left-0 z-40
        w-64 bg-neutral-900 text-white flex flex-col
        transition-transform duration-300
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}>
        {/* Brand */}
        <div className="px-6 pt-8 pb-6 border-b border-neutral-800">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">Priority Bags</span>
          </div>
          <h1 className="text-2xl font-black uppercase tracking-wider">Warehouse</h1>
          <p className="text-[11px] text-neutral-500 mt-0.5">Order fulfillment & dispatch</p>
        </div>

        {/* Stat cards */}
        <div className="px-4 py-5 space-y-2 border-b border-neutral-800">
          {STAT_CHIPS.map(s => (
            <div key={s.key} className="flex items-center justify-between bg-neutral-800 rounded-xl px-4 py-3">
              <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest">{s.label}</span>
              <span className={`text-xl font-black ${s.color.replace('text-', 'text-').replace('-600', '-400').replace('-500', '-400')}`}>
                {counts[s.key] || 0}
              </span>
            </div>
          ))}
          <button
            onClick={view === 'orders' ? fetchOrders : fetchStock}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-neutral-700 text-neutral-400 hover:text-white text-[11px] font-bold uppercase tracking-widest transition-colors mt-1"
          >
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 px-4 py-4 space-y-1">
          {NAV.map(item => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                onClick={() => { setView(item.id); setSidebarOpen(false); }}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all ${
                  active
                    ? 'bg-white text-neutral-900'
                    : 'text-neutral-400 hover:bg-neutral-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                <span>{item.label}</span>
                {item.pulse && !active && (
                  <span className="ml-auto flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-2 w-2 rounded-full bg-green-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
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
              {user?.name?.[0]?.toUpperCase() || 'W'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black text-white truncate">{user?.name || 'Warehouse'}</p>
              <p className="text-[10px] text-neutral-500 truncate">{user?.email || ''}</p>
            </div>
          </div>
          <button
            onClick={() => { logout(); navigate('/'); }}
            className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-neutral-400 hover:bg-neutral-800 hover:text-white text-xs font-bold transition-colors"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </aside>

      {/* ── Main content ─────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col overflow-hidden">

        {/* Top bar (mobile) */}
        <header className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-neutral-200">
          <button onClick={() => setSidebarOpen(true)} className="p-2 rounded-xl hover:bg-neutral-100 transition-colors">
            <Menu className="w-5 h-5 text-neutral-600" />
          </button>
          <span className="text-sm font-black uppercase tracking-widest text-neutral-900">
            {view === 'orders' ? 'Orders' : 'Live Stock'}
          </span>
          <NotificationBell
            innerRef={notifRef}
            notifications={notifications}
            unreadCount={unreadCount}
            open={showNotifs}
            setOpen={setShowNotifs}
            onItemClick={handleNotifClick}
            onMarkAll={markAllNotifsRead}
          />
        </header>

        {/* Top bar (desktop) — notification bell */}
        <header className="hidden md:flex items-center justify-end px-8 py-3 bg-white border-b border-neutral-200">
          <NotificationBell
            innerRef={notifRefDesktop}
            notifications={notifications}
            unreadCount={unreadCount}
            open={showNotifs}
            setOpen={setShowNotifs}
            onItemClick={handleNotifClick}
            onMarkAll={markAllNotifsRead}
          />
        </header>

        {/* Scrollable content */}
        <main className="flex-1 overflow-y-auto p-4 md:p-8">

          {/* ── Orders view ──────────────────────────────────────────────── */}
          {view === 'orders' && (
            <>
              {/* Status tabs */}
              <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar mb-4">
                {STATUS_TABS.map(tab => (
                  <button
                    key={tab.value}
                    onClick={() => setActiveTab(tab.value)}
                    className={`px-5 py-2 rounded-full text-xs font-black uppercase tracking-widest border transition-all whitespace-nowrap ${
                      activeTab === tab.value
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-white text-neutral-500 border-neutral-200 hover:border-neutral-500'
                    }`}
                  >
                    {tab.label}
                    {tab.value !== 'all' && counts[tab.value] > 0 && (
                      <span className={`ml-2 text-[10px] font-black px-1.5 py-0.5 rounded-full ${activeTab === tab.value ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-600'}`}>
                        {counts[tab.value]}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* Controls row */}
              <div className="flex flex-wrap gap-2 items-center mb-3">
                <button
                  onClick={() => setSortOrder(p => p === 'oldest' ? 'newest' : 'oldest')}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-200 bg-white text-xs font-bold text-neutral-500 hover:text-neutral-900 transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {sortOrder === 'oldest' ? 'Old→New' : 'New→Old'}
                </button>
                <button
                  onClick={() => setShowFilters(p => !p)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                    showFilters || dateFilter.from || dateFilter.to
                      ? 'border-neutral-900 text-neutral-900 bg-white'
                      : 'border-neutral-200 bg-white text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" /> Date filter
                  <ChevronDown className={`w-3 h-3 transition-transform ${showFilters ? 'rotate-180' : ''}`} />
                </button>
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                  <input
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Order # or distributor..."
                    className="pl-9 pr-4 py-2 rounded-xl border border-neutral-200 bg-white text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-500 w-full"
                  />
                </div>
              </div>

              {/* Date filter panel */}
              {showFilters && (
                <div className="flex flex-wrap gap-3 items-center bg-white rounded-2xl p-4 border border-neutral-200 mb-4">
                  <div className="flex items-center gap-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400">From</label>
                    <input type="date" value={dateFilter.from} onChange={e => setDateFilter(p => ({ ...p, from: e.target.value }))}
                      className="h-9 px-3 rounded-xl border border-neutral-200 bg-white text-sm text-neutral-900 focus:outline-none" />
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400">To</label>
                    <input type="date" value={dateFilter.to} onChange={e => setDateFilter(p => ({ ...p, to: e.target.value }))}
                      className="h-9 px-3 rounded-xl border border-neutral-200 bg-white text-sm text-neutral-900 focus:outline-none" />
                  </div>
                  {(dateFilter.from || dateFilter.to) && (
                    <button onClick={() => setDateFilter({ from: '', to: '' })} className="text-xs font-bold text-red-500 hover:underline">Clear</button>
                  )}
                </div>
              )}

              {/* Bulk action bar */}
              {activeTab === 'confirmed' && confirmedOrders.length > 0 && (
                <div className="flex items-center gap-3 mb-4 p-3 bg-white rounded-2xl border border-neutral-200">
                  <button onClick={toggleSelectAll} className="flex items-center gap-2 text-xs font-bold text-neutral-600 hover:text-neutral-900 transition-colors">
                    {allConfirmedSelected ? <CheckSquare className="w-4 h-4 text-neutral-900" /> : <Square className="w-4 h-4" />}
                    {allConfirmedSelected ? 'Deselect all' : 'Select all'}
                  </button>
                  {selectedIds.size > 0 && (
                    <>
                      <span className="text-xs text-neutral-400">{selectedIds.size} selected</span>
                      <button
                        onClick={() => openShipDialog(orders.filter(o => selectedIds.has(o.id)))}
                        className="ml-auto flex items-center gap-2 px-4 py-2 bg-neutral-900 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-neutral-700 transition-colors"
                      >
                        <Truck className="w-3.5 h-3.5" /> Bulk Ship ({selectedIds.size})
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Orders list */}
              {loading ? (
                <div className="flex justify-center py-24">
                  <div className="w-10 h-10 border-4 border-neutral-200 border-t-neutral-900 rounded-full animate-spin" />
                </div>
              ) : orders.length === 0 ? (
                <div className="text-center py-24">
                  <div className="inline-flex items-center justify-center w-16 h-16 bg-white rounded-full mb-4 shadow-sm">
                    <Package className="w-7 h-7 text-neutral-300" />
                  </div>
                  <p className="text-neutral-400 font-medium text-sm">No orders found</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {orders.map(order => (
                    <div
                      key={order.id}
                      onClick={() => setSelectedOrder(order)}
                      className={`bg-white rounded-2xl border p-4 flex flex-col md:flex-row md:items-center gap-3 cursor-pointer hover:shadow-sm transition-all ${
                        selectedIds.has(order.id) ? 'border-neutral-900 shadow-sm' : 'border-neutral-200 hover:border-neutral-300'
                      }`}
                    >
                      {activeTab === 'confirmed' && order.status === 'confirmed' && (
                        <div onClick={e => { e.stopPropagation(); toggleSelect(order.id); }} className="flex-shrink-0">
                          {selectedIds.has(order.id)
                            ? <CheckSquare className="w-5 h-5 text-neutral-900" />
                            : <Square className="w-5 h-5 text-neutral-300 hover:text-neutral-500" />}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-sm font-black text-neutral-900">#{order.order_number}</span>
                          <StatusBadge status={order.status} />
                          {order.is_punched && (
                            <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100 uppercase tracking-tight">Punched</span>
                          )}
                          {order.lr_no && (
                            <span className="text-[10px] font-bold text-green-600 bg-green-50 px-2 py-0.5 rounded-full">LR: {order.lr_no}</span>
                          )}
                        </div>
                        <p className="text-xs text-neutral-500 font-medium mb-0.5">
                          {order.user_name} · {new Date(order.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </p>
                        <p className="text-xs text-neutral-400 truncate">
                          {(() => {
                            const aggregated = {};
                            order.items?.forEach(i => {
                              if (!aggregated[i.product_id]) aggregated[i.product_id] = { ...i, quantity: 0 };
                              aggregated[i.product_id].quantity += i.quantity;
                            });
                            const display = Object.values(aggregated);
                            return (
                              <>
                                {display.slice(0, 2).map(i => `${i.product_name || 'Item'} ×${i.quantity}`).join(', ')}
                                {display.length > 2 && ` +${display.length - 2} more`}
                              </>
                            );
                          })()}
                        </p>
                        {order.warehouse_notes && (
                          <p className="text-[11px] text-amber-600 mt-1 font-medium truncate">Note: {order.warehouse_notes}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0">
                        <span className="text-base font-black text-neutral-900">₹{Math.round(order.total_amount).toLocaleString()}</span>
                        {order.status === 'processing' && (
                          <button
                            onClick={e => { e.stopPropagation(); handleConfirm(order); }}
                            className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-blue-500 transition-colors"
                          >
                            <CheckSquare className="w-3.5 h-3.5" /> Confirm
                          </button>
                        )}
                        {order.status === 'confirmed' && (
                          <button
                            onClick={e => { e.stopPropagation(); openShipDialog([order]); }}
                            className="flex items-center gap-1.5 px-3 py-2 bg-neutral-900 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-neutral-700 transition-colors"
                          >
                            <Truck className="w-3.5 h-3.5" /> Ship
                          </button>
                        )}
                        <ChevronRight className="w-4 h-4 text-neutral-300" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* ── Live Stock view ──────────────────────────────────────────── */}
          {view === 'stock' && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                  <h2 className="text-lg font-black text-neutral-900 uppercase tracking-wider">Live Product Stock</h2>
                  {stockRefreshedAt && (
                    <p className="text-[10px] text-neutral-400 mt-0.5">Updated {stockRefreshedAt.toLocaleTimeString('en-IN')} · auto-refreshes every 60s</p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
                    <input value={stockSearch} onChange={e => setStockSearch(e.target.value)} placeholder="Search products..."
                      className="pl-9 pr-4 py-2 rounded-xl border border-neutral-200 bg-white text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-500 w-44" />
                  </div>
                  <button onClick={fetchStock} disabled={stockLoading}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl border border-neutral-200 bg-white text-neutral-500 hover:text-neutral-900 text-xs font-bold uppercase tracking-widest transition-colors disabled:opacity-50">
                    <RefreshCw className={`w-3.5 h-3.5 ${stockLoading ? 'animate-spin' : ''}`} /> Refresh
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-5 mb-5 text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-green-500" />In Stock</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-400" />Low (≤20)</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-red-500" />Out of Stock</span>
              </div>

              {stockLoading && stockData.length === 0 ? (
                <div className="flex justify-center py-24">
                  <div className="w-8 h-8 border-4 border-neutral-200 border-t-neutral-900 rounded-full animate-spin" />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredStock.map(product => {
                    const level = product.stock === 0 ? 'out' : product.stock <= 20 ? 'low' : 'ok';
                    const colors = Array.isArray(product.colors) ? product.colors : [];
                    const colorStockSum = colors.reduce((s, c) => s + Number(c.stock || 0), 0);
                    // Per-colour counts are only meaningful when the breakdown is populated.
                    // If the product has stock but every colour reads 0, the split isn't tracked —
                    // show the colours as available without a misleading "0".
                    const colorStockKnown = colorStockSum > 0;
                    return (
                      <div key={product.id} className={`bg-white rounded-2xl border p-4 flex flex-col gap-3 ${
                        level === 'out' ? 'border-red-200' : level === 'low' ? 'border-amber-200' : 'border-neutral-200'}`}>
                        <div className="flex items-center gap-4">
                          {product.images?.[0]
                            ? <button type="button" onClick={() => openImagePreview(product, 0)}
                                className="relative w-12 h-12 rounded-xl overflow-hidden flex-shrink-0 group/img focus:outline-none focus:ring-2 focus:ring-blue-500"
                                title="View full image">
                                <img src={product.images[0]} alt={product.name} className="w-full h-full object-cover" />
                                <span className="absolute inset-0 bg-black/0 group-hover/img:bg-black/40 flex items-center justify-center transition-colors">
                                  <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover/img:opacity-100 transition-opacity" />
                                </span>
                                {product.images.length > 1 && (
                                  <span className="absolute bottom-0 right-0 bg-black/60 text-white text-[8px] font-bold px-1 rounded-tl">{product.images.length}</span>
                                )}
                              </button>
                            : <div className="w-12 h-12 rounded-xl bg-neutral-100 flex items-center justify-center flex-shrink-0"><Package className="w-5 h-5 text-neutral-400" /></div>
                          }
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-black text-neutral-900 truncate">{product.name}</p>
                            <p className="text-[10px] text-neutral-400 font-medium">{product.category}</p>
                            <p className="text-[10px] text-neutral-500 font-bold mt-0.5">₹{Number(product.price || 0).toLocaleString('en-IN')}</p>
                          </div>
                          <div className="text-right flex-shrink-0">
                            <p className={`text-2xl font-black leading-none ${level === 'out' ? 'text-red-500' : level === 'low' ? 'text-amber-500' : 'text-green-600'}`}>{product.stock}</p>
                            <p className="text-[9px] font-black uppercase tracking-widest text-neutral-400 mt-0.5">units</p>
                          </div>
                        </div>
                        {product.images?.[0] && (
                          <div className="flex items-center gap-2">
                            <button type="button" onClick={() => shareImage(product.images[0], product.name)}
                              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-neutral-900 text-white text-[11px] font-black uppercase tracking-widest hover:bg-neutral-700 transition-colors">
                              <Share2 className="w-3.5 h-3.5" /> Share
                            </button>
                            <button type="button" onClick={() => shareOnWhatsApp(product.images[0], product.name)}
                              className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-green-500 text-white text-[11px] font-black uppercase tracking-widest hover:bg-green-600 transition-colors" title="Share on WhatsApp">
                              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>
                            </button>
                          </div>
                        )}
                        {colors.length > 0 && (
                          <div className="pt-2 border-t border-neutral-100">
                            {!colorStockKnown && (
                              <p className="text-[9px] font-black uppercase tracking-widest text-neutral-300 mb-1">Colours (per-colour stock not tracked)</p>
                            )}
                            <div className="flex flex-wrap gap-1.5">
                              {colors.map((c, ci) => {
                                const cs = Number(c.stock || 0);
                                const dim = colorStockKnown && cs === 0;
                                return (
                                  <span key={ci}
                                    title={colorStockKnown ? `${c.name || 'Colour'}: ${cs} in stock` : (c.name || 'Colour')}
                                    className={`inline-flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full border text-[10px] font-bold ${dim ? 'border-neutral-200 text-neutral-300 line-through' : 'border-neutral-200 text-neutral-700'}`}>
                                    <span className="w-3 h-3 rounded-full border border-neutral-300 flex-shrink-0" style={{ background: colorSwatchBg(c) }} />
                                    {(c.name || 'Colour')}{colorStockKnown ? `: ${cs}` : ''}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {filteredStock.length === 0 && (
                    <div className="col-span-3 text-center py-16">
                      <Package className="w-8 h-8 text-neutral-300 mx-auto mb-3" />
                      <p className="text-sm text-neutral-400 font-medium">No products found</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>


      {/* ── Order Detail Drawer ───────────────────────────────────────────── */}
      {selectedOrder && (
        <>
          <div className="fixed inset-0 bg-black/40 z-40 backdrop-blur-sm" onClick={() => { setSelectedOrder(null); setEditingNotes(false); }} />
          <div className="fixed inset-y-0 right-0 w-full sm:w-[520px] bg-white z-50 shadow-2xl flex flex-col font-['Outfit'] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b border-neutral-100">
              <div>
                <p className="text-xs font-black text-neutral-400 uppercase tracking-widest mb-0.5">Order Details</p>
                <h2 className="text-xl font-black text-neutral-900">#{selectedOrder.order_number}</h2>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => printPackingSlip(selectedOrder)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-200 text-xs font-bold text-neutral-500 hover:text-neutral-900 transition-colors">
                  <Printer className="w-3.5 h-3.5" /> Print Slip
                </button>
                <button onClick={() => { setSelectedOrder(null); setEditingNotes(false); }} className="p-2 hover:bg-neutral-100 rounded-xl transition-colors">
                  <X className="w-5 h-5 text-neutral-500" />
                </button>
              </div>
            </div>

            <div className="flex-1 p-6 space-y-6">
              <div className="flex items-center justify-between">
                <StatusBadge status={selectedOrder.status} />
                <span className="text-xs text-neutral-400">{new Date(selectedOrder.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
              </div>

              {selectedOrder.lr_no && (
                <div className="bg-green-50 rounded-2xl p-4 border border-green-100">
                  <p className="text-[10px] font-black text-green-600 uppercase tracking-widest mb-1">LR Number</p>
                  <p className="text-sm font-black text-neutral-900">{selectedOrder.lr_no}</p>
                  {selectedOrder.lr_document_url && (
                    <a href={selectedOrder.lr_document_url} target="_blank" rel="noreferrer"
                      className="inline-flex items-center gap-1 mt-2 text-xs font-bold text-green-600 hover:underline">
                      <FileText className="w-3.5 h-3.5" /> View LR Document
                    </a>
                  )}
                </div>
              )}

              <div className={`rounded-2xl p-4 border transition-colors ${selectedOrder.is_punched ? 'bg-blue-50 border-blue-100' : 'bg-neutral-50 border-neutral-100'}`}>
                <div className="flex items-center justify-between">
                  <div>
                    <p className={`text-[10px] font-black uppercase tracking-widest mb-1 ${selectedOrder.is_punched ? 'text-blue-600' : 'text-neutral-400'}`}>ERP Status</p>
                    <p className="text-sm font-black text-neutral-900">{selectedOrder.is_punched ? 'Synced to ERP' : 'Pending ERP Punch'}</p>
                  </div>
                  <button 
                    onClick={(e) => { e.stopPropagation(); handleTogglePunch(selectedOrder.id, selectedOrder.is_punched); }}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${selectedOrder.is_punched ? 'bg-blue-600' : 'bg-neutral-200'}`}
                  >
                    <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${selectedOrder.is_punched ? 'translate-x-6' : 'translate-x-1'}`} />
                  </button>
                </div>
                <p className="text-[10px] text-neutral-500 mt-2 leading-relaxed">
                  {selectedOrder.is_punched 
                    ? "✓ This order is in your ERP. The portal will stop subtracting these units from live stock."
                    : "Toggle this when you have entered the order into your ERP to avoid double-deducting stock."}
                </p>
              </div>

              <div className="bg-neutral-50 rounded-2xl p-4">
                <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-1">Distributor</p>
                <p className="text-sm font-bold text-neutral-900">{selectedOrder.user_name}</p>
                <p className="text-xs text-neutral-500">{selectedOrder.user_email}</p>
              </div>

              {selectedOrder.shipping_address && (
                <div className="bg-neutral-50 rounded-2xl p-4">
                  <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Ship To</p>
                  <p className="text-sm font-bold text-neutral-900">{selectedOrder.shipping_address.name}</p>
                  <p className="text-xs text-neutral-500 mt-0.5">{selectedOrder.shipping_address.address}</p>
                  <p className="text-xs text-neutral-500">{selectedOrder.shipping_address.city}, {selectedOrder.shipping_address.state} – {selectedOrder.shipping_address.pincode}</p>
                  {selectedOrder.shipping_address.phone && (
                    <p className="text-xs text-neutral-500 mt-0.5">+91 {selectedOrder.shipping_address.phone}</p>
                  )}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-3">
                  <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">Items ({selectedOrder.items?.length})</p>
                  {selectedOrder.status === 'confirmed' && <span className="text-[10px] text-neutral-400">Tap pencil to edit qty</span>}
                </div>
                <div className="space-y-2">
                  {(() => {
                    const aggregated = {};
                    selectedOrder.items?.forEach(item => {
                      if (!aggregated[item.product_id]) aggregated[item.product_id] = { ...item, quantity: 0 };
                      aggregated[item.product_id].quantity += item.quantity;
                    });
                    return Object.values(aggregated).map((item, idx) => {
                      const prod = stockData.find(p => p.id === item.product_id);
                      const prodColors = Array.isArray(prod?.colors) ? prod.colors : [];
                      return (
                        <div key={idx} className="py-3 border-b border-neutral-100 last:border-0">
                          <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            {prod?.images?.[0]
                              ? <button type="button" onClick={() => openImagePreview(prod, 0)}
                                  className="relative w-11 h-11 rounded-lg overflow-hidden flex-shrink-0 group/oi focus:outline-none focus:ring-2 focus:ring-blue-500" title="View full image">
                                  <img src={prod.images[0]} alt={prod.name} className="w-full h-full object-cover" />
                                  <span className="absolute inset-0 bg-black/0 group-hover/oi:bg-black/40 flex items-center justify-center transition-colors">
                                    <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover/oi:opacity-100 transition-opacity" />
                                  </span>
                                </button>
                              : <div className="w-11 h-11 rounded-lg bg-neutral-100 flex items-center justify-center flex-shrink-0"><Package className="w-4 h-4 text-neutral-300" /></div>
                            }
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-neutral-900 truncate">{prod?.name || item.product_name || 'Product'}</p>
                              <p className="text-xs text-neutral-400">Total Qty: <span className="font-black">{item.quantity}</span></p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 flex-shrink-0">
                            <span className="text-sm font-black text-neutral-900">₹{Math.round(item.price * item.quantity).toLocaleString()}</span>
                            {selectedOrder.status === 'confirmed' && (
                              <button onClick={() => openEditItem(selectedOrder, item)}
                                className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-400 hover:text-neutral-900 transition-colors">
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          </div>
                          {prodColors.length > 0 && (() => {
                            const pColorSum = prodColors.reduce((s, c) => s + Number(c.stock || 0), 0);
                            const pKnown = pColorSum > 0;
                            return (
                            <div className="mt-2">
                              <p className="text-[9px] font-black uppercase tracking-widest text-neutral-400 mb-1">
                                {pKnown ? 'Available Colours in Stock' : 'Available Colours (per-colour stock not tracked)'}
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {prodColors.map((c, ci) => {
                                  const cs = Number(c.stock || 0);
                                  const dim = pKnown && cs === 0;
                                  return (
                                    <span key={ci}
                                      title={pKnown ? `${c.name || 'Colour'}: ${cs} in stock` : (c.name || 'Colour')}
                                      className={`inline-flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full border text-[10px] font-bold ${dim ? 'border-neutral-200 text-neutral-300 line-through' : 'border-neutral-200 text-neutral-700'}`}>
                                      <span className="w-3 h-3 rounded-full border border-neutral-300 flex-shrink-0" style={{ background: colorSwatchBg(c) }} />
                                      {(c.name || 'Colour')}{pKnown ? `: ${cs}` : ''}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                            );
                          })()}
                        </div>
                      );
                    });
                  })()}
                </div>
                <div className="flex justify-between items-center mt-4 pt-3 border-t border-neutral-200">
                  <span className="text-xs font-black text-neutral-500 uppercase tracking-widest">Total</span>
                  <span className="text-lg font-black text-neutral-900">₹{Math.round(selectedOrder.total_amount).toLocaleString()}</span>
                </div>
              </div>

              {selectedOrder.item_edit_remarks?.length > 0 && (
                <div className="bg-amber-50 rounded-2xl p-4 border border-amber-100">
                  <p className="text-[10px] font-black text-amber-600 uppercase tracking-widest mb-2">Edit History</p>
                  {selectedOrder.item_edit_remarks.map((r, i) => (
                    <div key={i} className="text-xs text-neutral-600 mb-1">
                      <span className="font-bold">{r.by}</span> changed {r.color} qty {r.old_qty}→{r.new_qty}
                      {r.text && <span className="italic"> "{r.text}"</span>}
                      <span className="text-neutral-400 ml-1">{new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">Warehouse Notes</p>
                  {!editingNotes && (
                    <button onClick={() => { setNotesText(selectedOrder.warehouse_notes || ''); setEditingNotes(true); }}
                      className="flex items-center gap-1 text-xs font-bold text-neutral-500 hover:text-neutral-900 transition-colors">
                      <Pencil className="w-3 h-3" /> Edit
                    </button>
                  )}
                </div>
                {editingNotes ? (
                  <div className="space-y-2">
                    <textarea value={notesText} onChange={e => setNotesText(e.target.value)} rows={3}
                      placeholder="Add internal notes (partial shipment, holds, remarks...)"
                      className="w-full px-4 py-3 rounded-xl border border-neutral-200 bg-white text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-500 resize-none" />
                    <div className="flex gap-2">
                      <button onClick={saveNotes} disabled={savingNotes}
                        className="flex-1 py-2 bg-neutral-900 text-white rounded-xl text-xs font-black uppercase tracking-widest disabled:opacity-50 hover:bg-neutral-700 transition-colors">
                        {savingNotes ? 'Saving...' : 'Save Notes'}
                      </button>
                      <button onClick={() => setEditingNotes(false)}
                        className="px-4 py-2 border border-neutral-200 rounded-xl text-xs font-bold text-neutral-500 hover:text-neutral-900 transition-colors">
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-neutral-50 rounded-2xl p-4 min-h-[60px]">
                    {selectedOrder.warehouse_notes
                      ? <p className="text-sm text-neutral-700">{selectedOrder.warehouse_notes}</p>
                      : <p className="text-sm text-neutral-400 italic">No notes</p>}
                  </div>
                )}
              </div>
            </div>

            {selectedOrder.status === 'processing' && (
              <div className="p-6 border-t border-neutral-100">
                <button onClick={() => { handleConfirm(selectedOrder); setSelectedOrder(null); }}
                  className="w-full py-4 bg-blue-600 text-white font-black uppercase tracking-widest rounded-2xl flex items-center justify-center gap-2 hover:bg-blue-500 transition-colors">
                  <CheckSquare className="w-4 h-4" /> Confirm Order
                </button>
              </div>
            )}
            {selectedOrder.status === 'confirmed' && (
              <div className="p-6 border-t border-neutral-100">
                <button onClick={() => openShipDialog([selectedOrder])}
                  className="w-full py-4 bg-neutral-900 text-white font-black uppercase tracking-widest rounded-2xl flex items-center justify-center gap-2 hover:bg-neutral-700 transition-colors">
                  <Truck className="w-4 h-4" /> Mark as Shipped
                </button>
              </div>
            )}
          </div>
        </>
      )}


      {/* ── Ship Dialog ───────────────────────────────────────────────────── */}
      {shipDialog.open && (
        <>
          <div className="fixed inset-0 bg-black/50 z-50 backdrop-blur-sm" onClick={() => !shipping && setShipDialog({ open: false, orders: [] })} />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl p-8 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-xl font-black text-neutral-900">Ship Order{shipDialog.orders.length > 1 ? 's' : ''}</h3>
                  {shipDialog.orders.length > 1
                    ? <p className="text-xs text-neutral-400 mt-0.5">{shipDialog.orders.length} orders · #{shipDialog.orders.map(o => o.order_number).join(', #')}</p>
                    : <p className="text-xs text-neutral-400 mt-0.5">#{shipDialog.orders[0]?.order_number}</p>}
                </div>
                <button onClick={() => !shipping && setShipDialog({ open: false, orders: [] })} className="p-2 rounded-xl hover:bg-neutral-100 transition-colors">
                  <X className="w-5 h-5 text-neutral-400" />
                </button>
              </div>
              <form onSubmit={handleShipSubmit} className="space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-black text-neutral-700 uppercase tracking-widest">LR Number <span className="text-red-500">*</span></label>
                  <input type="text" value={shipForm.lr_no} onChange={e => setShipForm(p => ({ ...p, lr_no: e.target.value }))}
                    placeholder="Enter Lorry Receipt number" required
                    className="w-full h-12 px-4 rounded-xl border border-neutral-200 bg-white text-neutral-900 text-sm font-medium placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900 transition-colors" />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-neutral-700 uppercase tracking-widest">LR Document <span className="text-neutral-400 font-medium normal-case tracking-normal">(optional)</span></label>
                  <FileDropZone file={shipForm.file} onFile={f => setShipForm(p => ({ ...p, file: f }))} accept="image/*,.pdf" />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-neutral-700 uppercase tracking-widest">Notes <span className="text-neutral-400 font-medium normal-case tracking-normal">(optional)</span></label>
                  <textarea value={shipForm.notes} onChange={e => setShipForm(p => ({ ...p, notes: e.target.value }))}
                    placeholder="Any dispatch notes or remarks..." rows={2}
                    className="w-full px-4 py-3 rounded-xl border border-neutral-200 bg-white text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900 transition-colors resize-none" />
                </div>
                <button type="submit" disabled={shipping}
                  className="w-full py-4 bg-neutral-900 text-white font-black uppercase tracking-widest rounded-2xl flex items-center justify-center gap-2 hover:bg-neutral-700 transition-colors disabled:opacity-50">
                  {shipping
                    ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    : <><Truck className="w-4 h-4" /> Confirm Shipment</>}
                </button>
              </form>
            </div>
          </div>
        </>
      )}


      {/* ── Edit Item Qty Dialog ─────────────────────────────────────────── */}
      {editItemDialog.open && (
        <>
          <div className="fixed inset-0 bg-black/50 z-50 backdrop-blur-sm" onClick={() => !savingItem && setEditItemDialog({ open: false, order: null, item: null })} />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl p-8 w-full max-w-sm shadow-2xl" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-lg font-black text-neutral-900">Edit Quantity</h3>
                  <p className="text-xs text-neutral-400 mt-0.5">{editItemDialog.item?.product_name} · {editItemDialog.item?.color}</p>
                </div>
                <button onClick={() => setEditItemDialog({ open: false, order: null, item: null })} className="p-2 rounded-xl hover:bg-neutral-100 transition-colors">
                  <X className="w-5 h-5 text-neutral-400" />
                </button>
              </div>
              <form onSubmit={saveItemQty} className="space-y-4">
                <div className="space-y-2">
                  <label className="text-xs font-black text-neutral-700 uppercase tracking-widest">Quantity</label>
                  <input type="number" min="0" value={editItemForm.quantity} onChange={e => setEditItemForm(p => ({ ...p, quantity: e.target.value }))} required
                    className="w-full h-12 px-4 rounded-xl border border-neutral-200 bg-white text-neutral-900 text-lg font-black focus:outline-none focus:border-neutral-900 transition-colors text-center" />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-neutral-700 uppercase tracking-widest">Remark <span className="text-neutral-400 font-medium normal-case tracking-normal">(reason for change)</span></label>
                  <input type="text" value={editItemForm.remark} onChange={e => setEditItemForm(p => ({ ...p, remark: e.target.value }))}
                    placeholder="e.g. Only 5 units available"
                    className="w-full h-11 px-4 rounded-xl border border-neutral-200 bg-white text-neutral-900 text-sm placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900 transition-colors" />
                </div>
                <button type="submit" disabled={savingItem}
                  className="w-full py-3.5 bg-neutral-900 text-white font-black uppercase tracking-widest rounded-2xl flex items-center justify-center gap-2 hover:bg-neutral-700 transition-colors disabled:opacity-50">
                  {savingItem ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : 'Save Changes'}
                </button>
              </form>
            </div>
          </div>
        </>
      )}

      {/* ── Full Image Viewer ─────────────────────────────────────────────── */}
      {imgPreview.open && (
        <div className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4" onClick={closeImagePreview}>
          <div className="absolute top-4 right-4 flex items-center gap-2" onClick={e => e.stopPropagation()}>
            <button onClick={() => shareImage(imgPreview.images[imgPreview.index], imgPreview.name)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-white text-neutral-900 hover:bg-neutral-100 text-xs font-black uppercase tracking-widest transition-colors" title="Share image with distributor">
              <Share2 className="w-4 h-4" /> Share
            </button>
            <button onClick={() => shareOnWhatsApp(imgPreview.images[imgPreview.index], imgPreview.name)}
              className="p-2 rounded-full bg-green-500 hover:bg-green-600 text-white transition-colors" title="Share on WhatsApp">
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>
            </button>
            <button onClick={() => copyImageLink(imgPreview.images[imgPreview.index])}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors" title="Copy image link">
              <Link2 className="w-5 h-5" />
            </button>
            <a href={imgPreview.images[imgPreview.index]} target="_blank" rel="noreferrer"
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors" title="Open / download">
              <Download className="w-5 h-5" />
            </a>
            <button onClick={closeImagePreview}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors" title="Close">
              <X className="w-6 h-6" />
            </button>
          </div>
          <div className="relative max-w-4xl w-full flex flex-col items-center" onClick={e => e.stopPropagation()}>
            <img
              src={imgPreview.images[imgPreview.index]}
              alt={imgPreview.name}
              className="max-h-[80vh] w-auto max-w-full object-contain rounded-2xl shadow-2xl"
            />
            <p className="mt-3 text-center text-sm font-bold text-white/90">{imgPreview.name}</p>
            {imgPreview.images.length > 1 && (
              <>
                <button onClick={() => stepImagePreview(-1)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors" title="Previous">
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <button onClick={() => stepImagePreview(1)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors" title="Next">
                  <ChevronRight className="w-6 h-6" />
                </button>
                <div className="mt-2 flex items-center gap-1.5">
                  {imgPreview.images.map((_, i) => (
                    <button key={i} onClick={() => setImgPreview(p => ({ ...p, index: i }))}
                      className={`w-2 h-2 rounded-full transition-colors ${i === imgPreview.index ? 'bg-white' : 'bg-white/40 hover:bg-white/60'}`} />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default WarehouseDashboard;
