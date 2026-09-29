import React, { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import {
  Package, Search, ChevronRight, X, RefreshCw, Truck, Printer,
  CheckSquare, Square, SlidersHorizontal, FileText, ImageIcon,
  Upload, Pencil, MessageSquare, ClipboardList, Calendar, ChevronDown,
  LayoutDashboard, Boxes, LogOut, Sun, Moon, Menu, Share2,
  FileSpreadsheet, Check, AlertCircle, ArrowRight, UploadCloud, Download,
  ExternalLink, FileCheck, CheckCircle2, ArrowUpDown
} from 'lucide-react';
import api, { getImgUrl } from '@/utils/api';
import { logout, getUser } from '@/utils/auth';
import { useNavigate } from 'react-router-dom';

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
  const [sharingImage, setSharingImage]   = useState(null);
  const [sidebarOpen, setSidebarOpen]     = useState(false);
  const [allCounts, setAllCounts]         = useState({});
  const [invoiceDialog, setInvoiceDialog] = useState({
    open: false,
    order: null,
    file: null,
    uploading: false,
    parsedData: null,
    metadata: null,
    itemsToSync: [],
    syncing: false,
    remark: ''
  });

  const user = getUser();
  const navigate = useNavigate();

  const fetchCounts = useCallback(async () => {
    try {
      const res = await api.get('/orders', { params: { limit: 500 } });
      const data = Array.isArray(res.data) ? res.data : [];
      const c = { processing: 0, confirmed: 0, shipped: 0, cancelled: 0, all: data.length };
      data.forEach(o => {
        if (c[o.status] !== undefined) c[o.status]++;
      });
      setAllCounts(c);
    } catch {}
  }, []);

  useEffect(() => {
    fetchCounts();
  }, [fetchCounts]);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: 500 };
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
      a.remove();
      URL.revokeObjectURL(url);
    } catch { toast.error('Download failed'); }
  };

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

  useEffect(() => {
    fetchStock();
  }, [fetchStock]);

  useEffect(() => {
    if (view === 'stock') {
      const iv = setInterval(fetchStock, 60000);
      return () => clearInterval(iv);
    }
  }, [view, fetchStock]);

  const counts = allCounts;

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
      fetchCounts();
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
      fetchCounts();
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

  const openEditItem = (order, item) => { 
    const colorsMap = {};
    if (item.colorList && item.colorList.length > 0) {
      // Keyed by the colour's ERP item code when it has one: two colours can share a name
      item.colorList.forEach(c => {
        colorsMap[c.sku || c.color] = c.quantity;
      });
    } else if (item.color) {
      colorsMap[item.color] = item.quantity;
    } else {
      colorsMap['Standard'] = item.quantity;
    }

    setEditItemForm({ 
      quantity: item.quantity, 
      remark: '',
      colorBreakdown: colorsMap,
      isMultiColor: item.colorList && item.colorList.length > 1
    }); 
    setEditItemDialog({ open: true, order, item }); 
  };

  const saveItemQty = async (e) => {
    e.preventDefault();
    const { order, item } = editItemDialog;
    setSavingItem(true);
    try {
      const payload = { 
        product_id: item.product_id, 
        quantity: Number(editItemForm.quantity),
        remark: editItemForm.remark?.trim() || undefined 
      };
      if (editItemForm.isMultiColor && editItemForm.colorBreakdown) {
        payload.color_breakdown = editItemForm.colorBreakdown;
      } else if (item.color) {
        payload.color = item.color;
      }
      await api.put(`/orders/${order.id}/items/quantity`, payload);
      toast.success('Quantity updated successfully');
      setEditItemDialog({ open: false, order: null, item: null });
      const refreshed = await api.get(`/orders/${order.id}`);
      setSelectedOrder(refreshed.data);
      fetchOrders();
      fetchCounts();
    } catch (err) { 
      toast.error(err.response?.data?.detail || 'Failed to update quantity'); 
    } finally { 
      setSavingItem(false); 
    }
  };

  const openInvoiceDialog = (order) => {
    setInvoiceDialog({
      open: true,
      order: order,
      file: null,
      uploading: false,
      parsedData: null,
      metadata: null,
      itemsToSync: [],
      syncing: false,
      remark: ''
    });
  };

  const handleInvoiceFileUpload = async (file) => {
    if (!file || !invoiceDialog.order) return;
    setInvoiceDialog(p => ({ ...p, uploading: true, file }));
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post(`/orders/${invoiceDialog.order.id}/invoice/upload`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const data = res.data;
      const comparisonItems = (data.comparison || []).map(c => ({
        ...c,
        apply_qty: c.invoice_qty,
        selected: true
      }));
      setInvoiceDialog(p => ({
        ...p,
        uploading: false,
        parsedData: data,
        metadata: data.metadata || {},
        itemsToSync: comparisonItems,
        remark: data.metadata?.invoice_no ? `Invoice #${data.metadata.invoice_no} sync` : 'Invoice quantity sync'
      }));
      toast.success(`Successfully parsed ${data.summary?.total_items_in_invoice || comparisonItems.length} items from invoice!`);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to parse invoice file');
      setInvoiceDialog(p => ({ ...p, uploading: false }));
    }
  };

  const handleApplyInvoiceSync = async () => {
    if (!invoiceDialog.order || !invoiceDialog.parsedData) return;
    setInvoiceDialog(p => ({ ...p, syncing: true }));
    try {
      const payload = {
        file_url: invoiceDialog.parsedData.file_url,
        file_name: invoiceDialog.parsedData.file_name,
        invoice_no: invoiceDialog.metadata?.invoice_no || undefined,
        invoice_date: invoiceDialog.metadata?.invoice_date || undefined,
        lr_no: invoiceDialog.metadata?.lr_no || undefined,
        eway_bill_no: invoiceDialog.metadata?.eway_bill_no || undefined,
        challan_no: invoiceDialog.metadata?.challan_no || undefined,
        items: invoiceDialog.itemsToSync.filter(i => i.selected).map(i => ({
          product_id: i.product_id,
          product_name: i.product_name,
          color: i.color || 'Standard',
          sku: i.sku || undefined,
          quantity: Number(i.apply_qty !== undefined ? i.apply_qty : i.invoice_qty),
          price: Number(i.price || i.invoice_rate || 0)
        })),
        remark: invoiceDialog.remark || undefined
      };

      const res = await api.post(`/orders/${invoiceDialog.order.id}/invoice/apply-sync`, payload);
      toast.success(res.data.message || 'Order synced with invoice successfully!');
      if (res.data.order) {
        setSelectedOrder(res.data.order);
      }
      setInvoiceDialog({ open: false, order: null, file: null, uploading: false, parsedData: null, metadata: null, itemsToSync: [], syncing: false, remark: '' });
      fetchOrders();
      fetchCounts();
      fetchStock();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to apply invoice sync');
      setInvoiceDialog(p => ({ ...p, syncing: false }));
    }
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
          <div className="w-9" />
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
                          {order.invoice_no && (
                            <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <FileText className="w-2.5 h-2.5" /> INV: {order.invoice_no}
                            </span>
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
                    const hasImage = !!product.images?.[0];
                    return (
                      <div key={product.id} className={`relative bg-white rounded-2xl border p-4 flex items-center gap-4 ${
                        level === 'out' ? 'border-red-200' : level === 'low' ? 'border-amber-200' : 'border-neutral-200'}`}>
                        <div className="relative flex-shrink-0">
                          {hasImage
                            ? <img src={getImgUrl(product.images[0], 200)} alt={product.name} className="w-12 h-12 rounded-xl object-cover" />
                            : <div className="w-12 h-12 rounded-xl bg-neutral-100 flex items-center justify-center"><Package className="w-5 h-5 text-neutral-400" /></div>
                          }
                          {hasImage && (
                            <button
                              onClick={() => shareImage(product.images[0], product.name)}
                              disabled={sharingImage === product.images[0]}
                              className="absolute -bottom-1.5 -right-1.5 bg-neutral-900 text-white rounded-full w-6 h-6 flex items-center justify-center shadow-md hover:bg-neutral-700 transition-colors disabled:opacity-50"
                              title="Share image"
                            >
                              <Share2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-black text-neutral-900 truncate">{product.name}</p>
                          <p className="text-[10px] text-neutral-400 font-medium">{product.category}</p>
                          <p className="text-[10px] text-neutral-500 font-bold mt-0.5">₹{Number(product.price || 0).toLocaleString('en-IN')}</p>
                          {product.colors && product.colors.length > 0 && (
                            <div className="flex items-center gap-1 flex-wrap mt-1.5">
                              {product.colors.slice(0, 8).map((c, i) => (
                                <div
                                  key={i}
                                  title={`${c.name || 'Color'}: ${c.stock ?? '?'} pcs`}
                                  className="w-3.5 h-3.5 rounded-full border border-neutral-200 flex-shrink-0"
                                  style={{ backgroundColor: getColorHex(c.name) }}
                                />
                              ))}
                              {product.colors.length > 8 && (
                                <span className="text-[9px] font-bold text-neutral-400">+{product.colors.length - 8}</span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className={`text-2xl font-black leading-none ${level === 'out' ? 'text-red-500' : level === 'low' ? 'text-amber-500' : 'text-green-600'}`}>{product.stock}</p>
                          <p className="text-[9px] font-black uppercase tracking-widest text-neutral-400 mt-0.5">units</p>
                        </div>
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
                <button onClick={() => openInvoiceDialog(selectedOrder)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-900 text-white text-xs font-black uppercase tracking-widest hover:bg-neutral-700 transition-colors shadow-sm"
                  title="Upload ERP Invoice to auto-match quantities">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-blue-400" />
                  {selectedOrder.invoice_no ? 'Re-match' : 'Invoice'}
                </button>
                <button onClick={() => printPackingSlip(selectedOrder)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-200 text-xs font-bold text-neutral-500 hover:text-neutral-900 transition-colors">
                  <Printer className="w-3.5 h-3.5" /> Slip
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

              {/* Attached Invoice Details */}
              {selectedOrder.invoice_no || selectedOrder.invoice_url ? (
                <div className="bg-gradient-to-br from-indigo-50/80 to-blue-50/80 rounded-2xl p-4 border border-indigo-100 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black text-[11px] shadow-sm">
                        INV
                      </div>
                      <div>
                        <p className="text-[10px] font-black text-indigo-600 uppercase tracking-widest">Tax Invoice Attached</p>
                        <p className="text-sm font-black text-neutral-900">#{selectedOrder.invoice_no || 'ERP Invoice'}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => openInvoiceDialog(selectedOrder)}
                      className="px-2.5 py-1 bg-white hover:bg-indigo-50 border border-indigo-200 rounded-lg text-xs font-bold text-indigo-700 transition-colors"
                    >
                      Re-sync
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs mt-3 pt-2.5 border-t border-indigo-100">
                    {selectedOrder.invoice_date && (
                      <div>
                        <span className="text-[10px] font-black text-neutral-400 uppercase">Date: </span>
                        <span className="font-bold text-neutral-800">{selectedOrder.invoice_date}</span>
                      </div>
                    )}
                    {selectedOrder.eway_bill_no && (
                      <div>
                        <span className="text-[10px] font-black text-neutral-400 uppercase">E-Way: </span>
                        <span className="font-bold text-neutral-800">{selectedOrder.eway_bill_no}</span>
                      </div>
                    )}
                    {selectedOrder.challan_no && (
                      <div>
                        <span className="text-[10px] font-black text-neutral-400 uppercase">Challan: </span>
                        <span className="font-bold text-neutral-800">{selectedOrder.challan_no}</span>
                      </div>
                    )}
                    {selectedOrder.lr_no && (
                      <div>
                        <span className="text-[10px] font-black text-neutral-400 uppercase">LR No: </span>
                        <span className="font-bold text-neutral-800">{selectedOrder.lr_no}</span>
                      </div>
                    )}
                  </div>
                  {selectedOrder.invoice_url && (
                    <a
                      href={getImgUrl(selectedOrder.invoice_url)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 mt-3 px-3 py-1.5 bg-white rounded-xl text-xs font-bold text-indigo-700 shadow-sm border border-indigo-100 hover:bg-indigo-50 transition-colors"
                    >
                      <FileText className="w-3.5 h-3.5 text-indigo-600" /> View / Download Invoice PDF
                    </a>
                  )}
                </div>
              ) : (
                <div className="bg-neutral-50 rounded-2xl p-4 border border-dashed border-neutral-300 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-white border border-neutral-200 flex items-center justify-center text-neutral-500 shadow-xs">
                      <FileSpreadsheet className="w-4 h-4 text-neutral-700" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-neutral-900">Auto-Match with ERP Invoice</p>
                      <p className="text-[10px] text-neutral-500 font-medium">Upload PDF / Excel to match items & quantities</p>
                    </div>
                  </div>
                  <button
                    onClick={() => openInvoiceDialog(selectedOrder)}
                    className="px-3 py-1.5 bg-neutral-900 text-white rounded-xl text-xs font-black uppercase tracking-wider hover:bg-neutral-700 transition-colors shrink-0"
                  >
                    Upload
                  </button>
                </div>
              )}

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
                  {['confirmed', 'processing'].includes(selectedOrder.status) && <span className="text-[10px] text-neutral-400">Tap pencil to edit qty</span>}
                </div>
                <div className="space-y-2">
                  {(() => {
                    const aggregated = {};
                    selectedOrder.items?.forEach(item => {
                      const pid = item.product_id;
                      if (!aggregated[pid]) {
                        aggregated[pid] = {
                          ...item,
                          product_id: pid,
                          product_name: item.product_name,
                          price: item.price,
                          quantity: 0,
                          colorList: []
                        };
                      }
                      aggregated[pid].quantity += item.quantity;
                      aggregated[pid].colorList.push({
                        color: item.color || 'Standard',
                        sku: item.sku || '',
                        quantity: item.quantity
                      });
                    });
                    return Object.values(aggregated).map((item, idx) => {
                      const prod = stockData.find(p => p.id === item.product_id);
                      const displayName = prod?.name || item.product_name || 'Product';
                      const itemWithMeta = { ...item, product_name: displayName };
                      return (
                        <div key={idx} className="py-3 border-b border-neutral-100 last:border-0">
                          <div className="flex items-center justify-between">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-bold text-neutral-900">{displayName}</p>
                              <p className="text-xs text-neutral-400">Total Qty: <span className="font-black text-neutral-800">{item.quantity}</span></p>
                            </div>
                            <div className="flex items-center gap-3 flex-shrink-0">
                              <span className="text-sm font-black text-neutral-900">₹{Math.round(item.price * item.quantity).toLocaleString()}</span>
                              {['confirmed', 'processing'].includes(selectedOrder.status) && (
                                <button onClick={() => openEditItem(selectedOrder, itemWithMeta)}
                                  className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-400 hover:text-neutral-900 transition-colors" title="Edit Quantity">
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          {item.colorList?.length > 1 && (
                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                              {item.colorList.map((c, ci) => (
                                <span key={ci} className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-neutral-100 text-neutral-600">
                                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getColorHex(c.color) }} />
                                  {c.color}: <span className="font-black text-neutral-900">{c.quantity}</span>
                                </span>
                              ))}
                            </div>
                          )}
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
            <div className="bg-white rounded-3xl p-6 sm:p-8 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h3 className="text-xl font-black text-neutral-900">Edit Quantity</h3>
                  <p className="text-sm font-bold text-neutral-700 mt-1">
                    {editItemDialog.item?.product_name || stockData.find(p => p.id === editItemDialog.item?.product_id)?.name || 'Product'}
                  </p>
                </div>
                <button onClick={() => setEditItemDialog({ open: false, order: null, item: null })} className="p-2 rounded-xl hover:bg-neutral-100 transition-colors">
                  <X className="w-5 h-5 text-neutral-400" />
                </button>
              </div>
              <form onSubmit={saveItemQty} className="space-y-4">
                {/* Total Quantity Input */}
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-black text-neutral-700 uppercase tracking-widest">Total Quantity</label>
                    <span className="text-xs font-bold text-neutral-400">Total units</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    value={editItemForm.quantity}
                    onChange={e => {
                      const newTot = Math.max(0, parseInt(e.target.value) || 0);
                      const currentBreakdown = { ...editItemForm.colorBreakdown };
                      const colorKeys = Object.keys(currentBreakdown);
                      if (colorKeys.length > 1) {
                        const base = Math.floor(newTot / colorKeys.length);
                        const rem = newTot % colorKeys.length;
                        colorKeys.forEach((k, idx) => {
                          currentBreakdown[k] = base + (idx < rem ? 1 : 0);
                        });
                      } else if (colorKeys.length === 1) {
                        currentBreakdown[colorKeys[0]] = newTot;
                      }
                      setEditItemForm(p => ({
                        ...p,
                        quantity: newTot,
                        colorBreakdown: currentBreakdown
                      }));
                    }}
                    required
                    className="w-full h-12 px-4 rounded-xl border border-neutral-200 bg-white text-neutral-900 text-xl font-black focus:outline-none focus:border-neutral-900 transition-colors text-center"
                  />
                </div>

                {/* Per-Color Inputs if multiple colors */}
                {editItemForm.isMultiColor && editItemForm.colorBreakdown && (
                  <div className="bg-neutral-50 rounded-2xl p-4 space-y-2 border border-neutral-100">
                    <p className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-1">Color Breakdown</p>
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {Object.entries(editItemForm.colorBreakdown).map(([colorName, qty]) => {
                        const line = editItemDialog.item?.colorList?.find(c => (c.sku || c.color) === colorName);
                        const label = line?.color || colorName;
                        return (
                        <div key={colorName} className="flex items-center justify-between gap-3 bg-white px-3 py-2 rounded-xl border border-neutral-200">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: getColorHex(label) }} />
                            <span className="text-xs font-bold text-neutral-800 truncate">{label}</span>
                            {line?.sku && <span className="text-[10px] font-bold text-neutral-400 flex-shrink-0">{line.sku}</span>}
                          </div>
                          <input
                            type="number"
                            min="0"
                            value={qty}
                            onChange={e => {
                              const newCQty = Math.max(0, parseInt(e.target.value) || 0);
                              const updatedBreakdown = {
                                ...editItemForm.colorBreakdown,
                                [colorName]: newCQty
                              };
                              const sumQty = Object.values(updatedBreakdown).reduce((a, b) => a + b, 0);
                              setEditItemForm(p => ({
                                ...p,
                                quantity: sumQty,
                                colorBreakdown: updatedBreakdown
                              }));
                            }}
                            className="w-20 h-8 px-2 rounded-lg border border-neutral-200 text-xs font-black text-center focus:outline-none focus:border-neutral-900"
                          />
                        </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Remark Input */}
                <div className="space-y-1.5">
                  <label className="text-xs font-black text-neutral-700 uppercase tracking-widest">
                    Remark <span className="text-neutral-400 font-medium normal-case tracking-normal">(reason for change)</span>
                  </label>
                  <input
                    type="text"
                    value={editItemForm.remark}
                    onChange={e => setEditItemForm(p => ({ ...p, remark: e.target.value }))}
                    placeholder="e.g. Adjusted due to warehouse stock"
                    className="w-full h-11 px-4 rounded-xl border border-neutral-200 bg-white text-neutral-900 text-sm placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900 transition-colors"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingItem}
                  className="w-full py-4 bg-neutral-900 text-white font-black uppercase tracking-widest rounded-2xl flex items-center justify-center gap-2 hover:bg-neutral-700 transition-colors disabled:opacity-50 mt-2"
                >
                  {savingItem ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : 'Save Changes'}
                </button>
              </form>
            </div>
          </div>
        </>
      )}


      {/* ── Upload & Match Invoice Dialog ─────────────────────────────────── */}
      {invoiceDialog.open && (
        <>
          <div className="fixed inset-0 bg-black/60 z-50 backdrop-blur-sm" onClick={() => !invoiceDialog.uploading && !invoiceDialog.syncing && setInvoiceDialog(p => ({ ...p, open: false }))} />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
            <div className="bg-white rounded-3xl p-6 sm:p-8 w-full max-w-4xl shadow-2xl my-auto max-h-[90vh] flex flex-col font-['Outfit']" onClick={e => e.stopPropagation()}>
              
              {/* Modal Header */}
              <div className="flex items-center justify-between pb-4 border-b border-neutral-100 flex-shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-neutral-900 text-white flex items-center justify-center">
                    <FileSpreadsheet className="w-5 h-5 text-blue-400" />
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-neutral-900">Upload & Match ERP Invoice</h3>
                    <p className="text-xs text-neutral-500 font-medium">
                      Order #{invoiceDialog.order?.order_number} · {invoiceDialog.order?.user_name}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => !invoiceDialog.uploading && !invoiceDialog.syncing && setInvoiceDialog(p => ({ ...p, open: false }))}
                  className="p-2 rounded-xl hover:bg-neutral-100 text-neutral-400 hover:text-neutral-900 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto py-5 space-y-6">
                
                {/* Mode 1: File Dropzone (if no parsed data yet) */}
                {!invoiceDialog.parsedData && (
                  <div className="space-y-4">
                    <div className="bg-blue-50/60 rounded-2xl p-4 border border-blue-100 text-xs text-blue-900">
                      <p className="font-bold flex items-center gap-1.5 mb-1 text-blue-950">
                        <FileCheck className="w-4 h-4 text-blue-600" /> Auto-Quantity Matching
                      </p>
                      Upload your ERP Tax Invoice (PDF or Excel). We will automatically extract the invoice number, date, LR number, E-way bill number, and match line items against the distributor's order.
                    </div>

                    <FileDropZone
                      file={invoiceDialog.file}
                      onFile={handleInvoiceFileUpload}
                      accept=".pdf,.xlsx,.xls,.csv"
                    />

                    {invoiceDialog.uploading && (
                      <div className="py-8 text-center space-y-3">
                        <div className="w-10 h-10 border-4 border-neutral-200 border-t-neutral-900 rounded-full animate-spin mx-auto" />
                        <p className="text-sm font-bold text-neutral-800">Reading & parsing invoice line items...</p>
                        <p className="text-xs text-neutral-400">Extracting quantities, colors, HSN, and metadata</p>
                      </div>
                    )}
                  </div>
                )}

                {/* Mode 2: Comparison & Sync Review */}
                {invoiceDialog.parsedData && (
                  <div className="space-y-5">
                    
                    {/* Metadata summary bar */}
                    <div className="bg-neutral-900 text-white rounded-2xl p-4 sm:p-5">
                      <div className="flex items-center justify-between mb-3 pb-3 border-b border-neutral-800">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black uppercase tracking-widest text-blue-400">Invoice Metadata</span>
                          <span className="text-xs font-black text-white px-2 py-0.5 bg-neutral-800 rounded-md">
                            {invoiceDialog.metadata?.invoice_no || 'Extracted'}
                          </span>
                        </div>
                        <button
                          onClick={() => setInvoiceDialog(p => ({ ...p, parsedData: null, file: null, itemsToSync: [] }))}
                          className="text-xs font-bold text-neutral-400 hover:text-white underline"
                        >
                          Upload Different File
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div>
                          <p className="text-[10px] font-black uppercase text-neutral-400 tracking-wider">Invoice Date</p>
                          <p className="font-bold text-neutral-200 mt-0.5">{invoiceDialog.metadata?.invoice_date || '—'}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-black uppercase text-neutral-400 tracking-wider">LR Number</p>
                          <p className="font-bold text-neutral-200 mt-0.5">{invoiceDialog.metadata?.lr_no || '—'}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-black uppercase text-neutral-400 tracking-wider">E-Way Bill</p>
                          <p className="font-bold text-neutral-200 mt-0.5">{invoiceDialog.metadata?.eway_bill_no || '—'}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-black uppercase text-neutral-400 tracking-wider">Challan No</p>
                          <p className="font-bold text-neutral-200 mt-0.5">{invoiceDialog.metadata?.challan_no || '—'}</p>
                        </div>
                      </div>
                    </div>

                    {/* Summary comparison badges */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="bg-neutral-50 rounded-2xl p-4 border border-neutral-200">
                        <p className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Order Quantity</p>
                        <p className="text-2xl font-black text-neutral-900 mt-1">{invoiceDialog.parsedData.summary?.order_total_qty || 0} <span className="text-xs font-bold text-neutral-500">units</span></p>
                        <p className="text-xs text-neutral-500 mt-0.5 font-bold">₹{Number(invoiceDialog.parsedData.summary?.order_total_amount || 0).toLocaleString('en-IN')}</p>
                      </div>

                      <div className="bg-blue-50 rounded-2xl p-4 border border-blue-100">
                        <p className="text-[10px] font-black uppercase tracking-widest text-blue-600">Invoice Quantity</p>
                        <p className="text-2xl font-black text-blue-950 mt-1">{invoiceDialog.parsedData.summary?.invoice_total_qty || 0} <span className="text-xs font-bold text-blue-600">units</span></p>
                        <p className="text-xs text-blue-700 mt-0.5 font-bold">₹{Number(invoiceDialog.parsedData.summary?.invoice_grand_total || 0).toLocaleString('en-IN')}</p>
                      </div>

                      <div className={`rounded-2xl p-4 border ${
                        (invoiceDialog.parsedData.summary?.qty_diff || 0) === 0
                          ? 'bg-green-50 border-green-200 text-green-900'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}>
                        <p className="text-[10px] font-black uppercase tracking-widest opacity-75">Difference</p>
                        <p className="text-2xl font-black mt-1">
                          {(invoiceDialog.parsedData.summary?.qty_diff || 0) > 0 ? `+${invoiceDialog.parsedData.summary?.qty_diff}` : invoiceDialog.parsedData.summary?.qty_diff || 0}
                          <span className="text-xs font-bold ml-1">units</span>
                        </p>
                        <p className="text-xs font-bold mt-0.5">
                          {(invoiceDialog.parsedData.summary?.qty_diff || 0) === 0 ? '✓ Exact quantity match' : 'Quantities will be synced'}
                        </p>
                      </div>
                    </div>

                    {/* Comparison Table */}
                    <div className="border border-neutral-200 rounded-2xl overflow-hidden">
                      <div className="bg-neutral-50 px-4 py-3 border-b border-neutral-200 flex items-center justify-between">
                        <span className="text-xs font-black uppercase tracking-widest text-neutral-600">
                          Line Items Comparison ({invoiceDialog.itemsToSync.length})
                        </span>
                        <span className="text-[10px] font-bold text-neutral-400">
                          Green = Matched · Amber = Adjusted Qty · Blue = Extra/New
                        </span>
                      </div>

                      <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead className="bg-white sticky top-0 border-b border-neutral-100 z-10">
                            <tr className="text-[10px] font-black uppercase tracking-wider text-neutral-400">
                              <th className="py-2.5 px-3">Product / Model</th>
                              <th className="py-2.5 px-2">Color</th>
                              <th className="py-2.5 px-2 text-center">Order Qty</th>
                              <th className="py-2.5 px-2 text-center">Inv Qty</th>
                              <th className="py-2.5 px-2 text-center">Diff</th>
                              <th className="py-2.5 px-3 text-right">Rate / Unit</th>
                              <th className="py-2.5 px-3 text-center">Sync Qty</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {invoiceDialog.itemsToSync.map((row, idx) => {
                              const diff = row.diff || 0;

                              return (
                                <tr key={idx} className={`hover:bg-neutral-50/80 transition-colors ${!row.selected ? 'opacity-40' : ''}`}>
                                  <td className="py-2.5 px-3">
                                    <div className="font-bold text-neutral-900 truncate max-w-[220px]" title={row.product_name || row.invoice_desc}>
                                      {row.product_name || row.invoice_desc}
                                    </div>
                                    {row.invoice_code && (
                                      <span className="text-[10px] text-neutral-400">{row.invoice_code}</span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2">
                                    <span className="inline-flex items-center gap-1 font-bold text-neutral-700">
                                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: getColorHex(row.color) }} />
                                      {row.color || 'Standard'}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-2 text-center font-bold text-neutral-600">
                                    {row.order_qty}
                                  </td>
                                  <td className="py-2.5 px-2 text-center font-black text-neutral-900">
                                    {row.invoice_qty}
                                  </td>
                                  <td className="py-2.5 px-2 text-center">
                                    {diff === 0 ? (
                                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-black bg-green-100 text-green-700">0</span>
                                    ) : diff > 0 ? (
                                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-700">+{diff}</span>
                                    ) : (
                                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-700">{diff}</span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-bold text-neutral-700">
                                    ₹{Math.round(row.invoice_rate || row.price || 0).toLocaleString('en-IN')}
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    <input
                                      type="number"
                                      min="0"
                                      value={row.apply_qty !== undefined ? row.apply_qty : row.invoice_qty}
                                      onChange={e => {
                                        const val = Math.max(0, parseInt(e.target.value) || 0);
                                        const updated = [...invoiceDialog.itemsToSync];
                                        updated[idx].apply_qty = val;
                                        setInvoiceDialog(p => ({ ...p, itemsToSync: updated }));
                                      }}
                                      className="w-16 h-7 px-1.5 rounded-lg border border-neutral-200 text-center font-black text-xs focus:outline-none focus:border-neutral-900"
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Remark & Action Form */}
                    <div className="space-y-2">
                      <label className="text-xs font-black text-neutral-700 uppercase tracking-widest">
                        Sync Remark <span className="text-neutral-400 font-medium normal-case tracking-normal">(optional)</span>
                      </label>
                      <input
                        type="text"
                        value={invoiceDialog.remark}
                        onChange={e => setInvoiceDialog(p => ({ ...p, remark: e.target.value }))}
                        placeholder="e.g. Quantities matched against Tax Invoice"
                        className="w-full h-11 px-4 rounded-xl border border-neutral-200 bg-white text-neutral-900 text-sm placeholder:text-neutral-400 focus:outline-none focus:border-neutral-900"
                      />
                    </div>

                  </div>
                )}

              </div>

              {/* Modal Footer */}
              {invoiceDialog.parsedData && (
                <div className="pt-4 border-t border-neutral-100 flex items-center justify-end gap-3 flex-shrink-0">
                  <button
                    onClick={() => setInvoiceDialog(p => ({ ...p, open: false }))}
                    className="px-5 py-3 border border-neutral-200 rounded-xl text-xs font-bold text-neutral-600 hover:text-neutral-900 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleApplyInvoiceSync}
                    disabled={invoiceDialog.syncing}
                    className="px-6 py-3 bg-neutral-900 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-neutral-700 transition-colors flex items-center gap-2 disabled:opacity-50 shadow-md"
                  >
                    {invoiceDialog.syncing ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <Check className="w-4 h-4" /> Apply & Sync Order ({invoiceDialog.itemsToSync.reduce((a, b) => a + (b.apply_qty !== undefined ? b.apply_qty : b.invoice_qty), 0)} units)
                      </>
                    )}
                  </button>
                </div>
              )}

            </div>
          </div>
        </>
      )}

    </div>
  );
};

export default WarehouseDashboard;

