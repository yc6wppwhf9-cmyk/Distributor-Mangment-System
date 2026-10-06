import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Package, ShoppingBag, IndianRupee, Download, TrendingUp, Search,
  ChevronRight, LayoutDashboard, Clock, History, Box, Truck, FileText,
  ExternalLink, XCircle, CheckCircle, AlertCircle, X, Ban, FileSpreadsheet,
  MessageSquare, Send
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import api, { getImgUrl } from '@/utils/api';
import { getUser } from '../utils/auth';
import { Button } from '../components/ui/button';

const DistributorDashboard = () => {
  const [activeTab, setActiveTab] = useState('overview');
  const [statusFilter, setStatusFilter] = useState('all');
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [cartCount, setCartCount] = useState(0);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [cancellingId, setCancellingId] = useState(null);
  const [feedbacks, setFeedbacks] = useState([]);
  const [feedbackReplies, setFeedbackReplies] = useState({});
  const [sendingReplyId, setSendingReplyId] = useState(null);
  const user = getUser();
  const navigate = useNavigate();

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [ordersRes, statsRes, cartRes, productsRes] = await Promise.all([
        api.get('/orders', { params: { limit: 500 } }),
        api.get('/stats'),
        api.get('/cart'),
        api.get('/products')
      ]);
      setOrders(ordersRes.data || []);
      setStats(statsRes.data);
      setCartCount(cartRes.data.items?.length || 0);
      setProducts(productsRes.data || []);
      api.get('/feedback/mine')
        .then(res => setFeedbacks(Array.isArray(res.data) ? res.data : []))
        .catch(() => {});
    } catch (error) {
      toast.error('Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  };

  const unreadFeedbackCount = feedbacks.filter(f => f.distributor_unread).length;

  useEffect(() => {
    if (activeTab === 'feedback' && unreadFeedbackCount > 0) {
      api.put('/feedback/mine/seen').catch(() => {});
      setFeedbacks(prev => prev.map(f => ({ ...f, distributor_unread: false })));
    }
  }, [activeTab, unreadFeedbackCount]);

  const handleFeedbackReply = async (feedbackId) => {
    const text = (feedbackReplies[feedbackId] || '').trim();
    if (!text) return;
    setSendingReplyId(feedbackId);
    try {
      const res = await api.post(`/feedback/${feedbackId}/reply`, { reply_text: text });
      setFeedbacks(prev => prev.map(f => f.id === feedbackId
        ? { ...f, replies: [...(f.replies || []), res.data.reply] }
        : f));
      setFeedbackReplies(prev => ({ ...prev, [feedbackId]: '' }));
      toast.success('Reply sent');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to send reply');
    } finally {
      setSendingReplyId(null);
    }
  };

  const statusCounts = useMemo(() => {
    const counts = { all: orders.length, processing: 0, confirmed: 0, shipped: 0, cancelled: 0 };
    orders.forEach(o => {
      if (counts[o.status] !== undefined) counts[o.status]++;
    });
    return counts;
  }, [orders]);

  const getStatusColor = (status) => {
    const colors = {
      processing: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
      confirmed: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
      shipped: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
      cancelled: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
    };
    return colors[status] || 'bg-neutral-100 text-neutral-600';
  };

  const handleReorder = async (order) => {
    const tid = toast.loading('Adding items to cart...');
    try {
      await Promise.all(order.items.map(item =>
        api.post('/cart/add', {
          product_id: item.product_id,
          quantity: item.quantity,
          color: item.color,
          price: item.price
        })
      ));
      setCartCount(c => c + order.items.length);
      toast.success('Items added to cart!', { id: tid });
      navigate('/cart');
    } catch (err) {
      toast.error('Failed to reorder', { id: tid });
    }
  };

  const handleCancelOrder = async (orderId) => {
    if (!window.confirm('Are you sure you want to cancel this order?')) return;
    setCancellingId(orderId);
    try {
      await api.put(`/orders/${orderId}/cancel`);
      toast.success('Order cancelled successfully');
      if (selectedOrder?.id === orderId) {
        setSelectedOrder(prev => prev ? { ...prev, status: 'cancelled' } : null);
      }
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to cancel order');
    } finally {
      setCancellingId(null);
    }
  };

  const handleDownloadHistory = async () => {
    const tid = toast.loading('Generating Excel Report...');
    try {
      const response = await api.get('/reports/orders/excel', { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Order_History_${user?.name?.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success('Report downloaded!', { id: tid });
    } catch (err) {
      toast.error('Failed to generate report', { id: tid });
    }
  };

  const StatCard = ({ icon: Icon, label, value, color, onClick, subtitle }) => (
    <div
      onClick={onClick}
      className={`p-4 sm:p-6 md:p-8 rounded-2xl sm:rounded-[32px] text-left border-2 bg-white border-neutral-100 dark:bg-neutral-900 dark:border-neutral-800 transition-all ${
        onClick ? 'cursor-pointer hover:border-neutral-300 dark:hover:border-neutral-700 hover:shadow-md' : ''
      }`}
    >
      <div className="flex items-center justify-between mb-3 sm:mb-6">
        <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-neutral-50 dark:bg-neutral-800 flex items-center justify-center">
          <Icon className={`w-4 h-4 sm:w-6 sm:h-6 ${color}`} />
        </div>
        {onClick && <ChevronRight className="w-4 h-4 text-neutral-300 dark:text-neutral-600" />}
      </div>
      <p className="text-[9px] sm:text-xs font-black uppercase tracking-[0.2em] mb-1 text-neutral-400">{label}</p>
      <p className="text-xl sm:text-2xl md:text-3xl font-black tracking-tight text-neutral-900 dark:text-white">{value}</p>
      {subtitle && <p className="text-[10px] text-neutral-400 font-bold mt-1">{subtitle}</p>}
    </div>
  );

  const OrderDetailModal = ({ order, onClose }) => {
    if (!order) return null;
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-6 bg-black/60 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div
          initial={{ y: '100%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          transition={{ type: 'spring', damping: 30, stiffness: 300 }}
          className="bg-white dark:bg-neutral-950 w-full sm:max-w-2xl max-h-[92vh] rounded-t-3xl sm:rounded-[40px] shadow-2xl overflow-hidden flex flex-col"
          onClick={e => e.stopPropagation()}
        >
          {/* Drag handle — mobile only */}
          <div className="flex justify-center pt-3 pb-1 sm:hidden">
            <div className="w-10 h-1 bg-neutral-200 dark:bg-neutral-700 rounded-full" />
          </div>

          {/* Header */}
          <div className="px-5 py-4 sm:p-8 border-b border-neutral-100 dark:border-neutral-900 flex items-center justify-between bg-neutral-50/50 dark:bg-neutral-900/50">
            <div>
              <p className="text-[9px] sm:text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-0.5">Order Details</p>
              <h2 className="text-lg sm:text-2xl font-black text-neutral-900 dark:text-white uppercase tracking-tighter">{order.order_number}</h2>
            </div>
            <button
              onClick={onClose}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-white dark:bg-neutral-800 flex items-center justify-center text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors border border-neutral-100 dark:border-neutral-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto px-5 py-4 sm:p-8 space-y-5 sm:space-y-8 no-scrollbar">
            {/* Summary Grid */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-100 dark:border-neutral-800">
                <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-1.5">Status</p>
                <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest ${getStatusColor(order.status)}`}>
                  {order.status}
                </span>
              </div>
              <div className="p-3 sm:p-5 rounded-2xl sm:rounded-3xl bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-100 dark:border-neutral-800">
                <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-1.5">Date</p>
                <p className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white">
                  {new Date(order.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                </p>
              </div>
            </div>

            {/* Cancelled Notice */}
            {order.status === 'cancelled' && (
              <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/30 flex items-center gap-3">
                <Ban className="w-5 h-5 text-rose-600 shrink-0" />
                <div>
                  <p className="text-xs font-black text-rose-900 dark:text-rose-300 uppercase tracking-wide">Order Cancelled</p>
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">This order was cancelled and inventory stock has been restored.</p>
                </div>
              </div>
            )}

            {/* Items */}
            <div>
              <p className="text-[9px] sm:text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-3">Items Ordered</p>
              <div className="space-y-2">
                {(() => {
                  const aggregated = {};
                  order.items.forEach(item => {
                    if (!aggregated[item.product_id]) aggregated[item.product_id] = { ...item, quantity: 0 };
                    aggregated[item.product_id].quantity += item.quantity;
                  });
                  return Object.values(aggregated).map((item, idx) => {
                    const prod = products.find(p => p.id === item.product_id);
                    return (
                      <div key={idx} className="flex items-center gap-3 p-3 sm:p-4 rounded-2xl sm:rounded-3xl bg-white dark:bg-neutral-900 border border-neutral-100 dark:border-neutral-800">
                        <div className="w-10 h-10 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl bg-neutral-50 dark:bg-neutral-800 flex items-center justify-center shrink-0">
                          {prod?.images?.[0] ? (
                            <img src={prod.images[0]} alt="" className="w-8 h-8 sm:w-10 sm:h-10 object-contain" />
                          ) : (
                            <Box className="w-4 h-4 sm:w-6 sm:h-6 text-neutral-300" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] sm:text-xs font-black text-neutral-900 dark:text-white uppercase truncate">{prod?.name || item.product_name || 'Item'}</p>
                          <p className="text-[9px] sm:text-[10px] font-bold text-neutral-400 uppercase">Total Qty: {item.quantity}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs sm:text-sm font-black text-neutral-900 dark:text-white">₹{Math.round(item.price * item.quantity).toLocaleString()}</p>
                          <p className="text-[9px] font-bold text-neutral-400">₹{Math.round(item.price)}/pc</p>
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

            {/* Shipping & Invoice Info */}
            {(order.lr_no || order.invoice_no || order.warehouse_notes || order.status === 'shipped') && (
              <div>
                <p className="text-[9px] sm:text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-3">Shipping & Tax Invoice</p>
                <div className="p-4 sm:p-6 rounded-2xl sm:rounded-[32px] bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 space-y-3">
                  {order.invoice_no && (
                    <div className="flex items-center gap-3 pb-3 border-b border-emerald-100/60 dark:border-emerald-900/40">
                      <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                        <FileSpreadsheet className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-[9px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-widest">Tax Invoice</p>
                        <p className="text-sm font-black text-emerald-950 dark:text-white">#{order.invoice_no} {order.invoice_date ? `· ${order.invoice_date}` : ''}</p>
                        {order.eway_bill_no && <p className="text-[10px] text-neutral-500 font-bold">E-Way Bill: {order.eway_bill_no}</p>}
                      </div>
                    </div>
                  )}
                  {order.lr_no ? (
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                        <Truck className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-[9px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">LR / Tracking Number</p>
                        <p className="text-sm font-black text-emerald-950 dark:text-white">{order.lr_no}</p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 text-neutral-500">
                      <Truck className="w-4 h-4" />
                      <span className="text-xs font-bold">Shipped from warehouse</span>
                    </div>
                  )}
                  {order.warehouse_notes && (
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-400 shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest">Warehouse Notes</p>
                        <p className="text-xs font-bold text-neutral-600 dark:text-neutral-400">{order.warehouse_notes}</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-4 sm:p-8 border-t border-neutral-100 dark:border-neutral-900 bg-neutral-50/50 dark:bg-neutral-900/50 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-0.5">Total</p>
              <p className="text-2xl sm:text-3xl font-black text-neutral-900 dark:text-white tracking-tighter">₹{Math.round(order.total_amount).toLocaleString()}</p>
            </div>
            <div className="flex items-center gap-2">
              {order.status === 'processing' && (
                <Button
                  onClick={() => handleCancelOrder(order.id)}
                  disabled={cancellingId === order.id}
                  variant="outline"
                  className="h-11 sm:h-14 px-4 sm:px-6 rounded-xl sm:rounded-2xl border-2 border-rose-200 text-rose-600 hover:bg-rose-50 font-black uppercase text-[9px] sm:text-[10px] tracking-widest"
                >
                  <Ban className="w-3.5 h-3.5 mr-1.5" /> Cancel Order
                </Button>
              )}
              {order.invoice_url && (
                <a
                  href={getImgUrl(order.invoice_url)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 sm:px-6 h-11 sm:h-14 bg-indigo-600 text-white rounded-xl sm:rounded-2xl text-[9px] sm:text-[10px] font-black uppercase tracking-widest hover:bg-indigo-700 transition-all flex items-center gap-1.5 shadow-lg shadow-indigo-600/20"
                >
                  <FileText className="w-3.5 h-3.5" /> Tax Invoice <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {order.lr_document_url && (
                <a
                  href={order.lr_document_url}
                  target="_blank"
                  rel="noreferrer"
                  className="px-5 sm:px-8 h-11 sm:h-14 bg-emerald-600 text-white rounded-xl sm:rounded-2xl text-[9px] sm:text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-all flex items-center gap-2 shadow-lg shadow-emerald-600/20"
                >
                  <FileText className="w-3.5 h-3.5" /> LR Doc <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </motion.div>
      </motion.div>
    );
  };

  const OrderItem = ({ order }) => (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="p-4 sm:p-6 md:p-8 rounded-2xl sm:rounded-[32px] border-2 border-neutral-100 dark:border-neutral-800 bg-white dark:bg-neutral-900/50 hover:border-neutral-200 dark:hover:border-neutral-700 transition-all"
    >
      {/* Top row: order number + status */}
      <div className="flex items-center justify-between gap-3 mb-3 sm:mb-6">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-neutral-50 dark:bg-neutral-800 flex items-center justify-center shrink-0">
            <ShoppingBag className="w-4 h-4 sm:w-6 sm:h-6 text-neutral-400" />
          </div>
          <div className="min-w-0">
            <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest">Order</p>
            <p className="text-sm sm:text-base font-black text-neutral-900 dark:text-white uppercase truncate">{order.order_number}</p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className={`px-3 py-1 sm:px-5 sm:py-2 rounded-xl sm:rounded-2xl text-[9px] sm:text-[10px] font-black uppercase tracking-widest ${getStatusColor(order.status)}`}>
            {order.status}
          </span>
          <p className="text-[9px] text-neutral-400 font-bold">{new Date(order.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
        </div>
      </div>

      {/* Items list */}
      <div className="mb-3 sm:mb-6">
        <div className="space-y-1.5">
          {(() => {
            const aggregated = {};
            order.items.forEach(item => {
              if (!aggregated[item.product_id]) aggregated[item.product_id] = { ...item, quantity: 0 };
              aggregated[item.product_id].quantity += item.quantity;
            });
            const displayItems = Object.values(aggregated);
            return (
              <>
                {displayItems.slice(0, 3).map((item, idx) => {
                  const prod = products.find(p => p.id === item.product_id);
                  return (
                    <div key={idx} className="flex items-center justify-between py-1.5 sm:py-2 border-b border-neutral-50 dark:border-neutral-800/50 last:border-0">
                      <span className="text-[11px] sm:text-xs font-bold text-neutral-700 dark:text-neutral-300 uppercase truncate mr-2">{prod?.name || item.product_name || 'Item'}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] sm:text-xs font-black text-neutral-900 dark:text-white">{item.quantity} pcs</span>
                      </div>
                    </div>
                  );
                })}
                {displayItems.length > 3 && (
                  <p className="text-[9px] font-bold text-neutral-400 italic pt-0.5">+{displayItems.length - 3} more articles</p>
                )}
              </>
            );
          })()}
        </div>
      </div>

      {/* Invoice & LR Tracking (when available) */}
      {(order.lr_no || order.invoice_no) && (
        <div className="mb-3 sm:mb-5 p-3 sm:p-4 rounded-xl sm:rounded-2xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-800/40 space-y-2">
          {order.invoice_no && (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-[8px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-widest">Tax Invoice</p>
                  <p className="text-xs sm:text-sm font-black text-emerald-950 dark:text-white truncate">#{order.invoice_no}</p>
                </div>
              </div>
              {order.invoice_url && (
                <a href={getImgUrl(order.invoice_url)} target="_blank" rel="noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-[9px] font-black uppercase tracking-widest hover:bg-indigo-700 transition-colors shrink-0 shadow-xs"
                >
                  <FileText className="w-3 h-3" /> Invoice
                </a>
              )}
            </div>
          )}
          {order.lr_no && (
            <div className={`flex items-center justify-between gap-3 ${order.invoice_no ? 'pt-2 border-t border-emerald-100/60 dark:border-emerald-900/40' : ''}`}>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center shrink-0">
                  <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-[8px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">LR / Tracking Number</p>
                  <p className="text-xs sm:text-sm font-black text-emerald-950 dark:text-white truncate">{order.lr_no}</p>
                </div>
              </div>
              {order.lr_document_url && (
                <a href={order.lr_document_url} target="_blank" rel="noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-[9px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-colors shrink-0"
                >
                  <FileText className="w-3 h-3" /> LR Doc
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {/* Footer: total + action buttons */}
      <div className="flex items-center justify-between pt-3 sm:pt-5 border-t border-neutral-100 dark:border-neutral-800/50 gap-3">
        <div>
          <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-0.5">Total</p>
          <p className="text-xl sm:text-3xl font-black text-neutral-900 dark:text-white tracking-tighter">₹{Math.round(order.total_amount).toLocaleString()}</p>
        </div>
        <div className="flex items-center gap-2">
          {order.status === 'processing' && (
            <Button
              onClick={() => handleCancelOrder(order.id)}
              disabled={cancellingId === order.id}
              variant="outline"
              className="h-10 sm:h-12 px-3 sm:px-4 rounded-xl border-2 font-black uppercase text-[9px] sm:text-[10px] tracking-widest text-rose-600 border-rose-100 dark:border-rose-900/30 hover:bg-rose-50 dark:hover:bg-rose-900/10"
            >
              Cancel
            </Button>
          )}
          <Button
            onClick={() => handleReorder(order)}
            variant="outline"
            className="h-10 sm:h-12 px-4 sm:px-6 rounded-xl border-2 font-black uppercase text-[9px] sm:text-[10px] tracking-widest text-red-600 border-red-100 dark:border-red-900/30 hover:bg-red-50 dark:hover:bg-red-900/10"
          >
            Reorder
          </Button>
          <Button
            onClick={() => setSelectedOrder(order)}
            variant="outline"
            className="h-10 sm:h-12 px-4 sm:px-6 rounded-xl border-2 font-black uppercase text-[9px] sm:text-[10px] tracking-widest"
          >
            Details
          </Button>
        </div>
      </div>
    </motion.div>
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-white dark:bg-black flex items-center justify-center">
        <div className="w-16 h-16 border-4 border-neutral-100 border-t-red-600 rounded-full animate-spin" />
      </div>
    );
  }

  const filteredOrders = orders.filter(o => {
    const matchesStatus = statusFilter === 'all' || o.status === statusFilter;
    const matchesSearch = !searchQuery.trim() ||
      o.order_number?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (o.lr_no && o.lr_no.toLowerCase().includes(searchQuery.toLowerCase())) ||
      o.items?.some(i => (i.product_name || '').toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="min-h-screen bg-[#fafafa] dark:bg-black transition-colors duration-500">
      <Navbar cartCount={cartCount} />

      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 py-6 sm:py-12 lg:py-20">
        {/* Header Section */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 sm:gap-10 mb-6 sm:mb-12 lg:mb-16">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
          >
            <div className="flex items-center gap-2 sm:gap-3 mb-2 sm:mb-4">
              <span className="px-2.5 py-1 bg-red-600 text-white text-[9px] sm:text-[10px] font-black uppercase tracking-[0.2em] rounded-full">
                Verified Distributor
              </span>
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            </div>
            <h1 className="text-3xl sm:text-5xl lg:text-7xl font-black tracking-tighter text-neutral-900 dark:text-white uppercase leading-none mb-2 sm:mb-4">
              {user?.name?.split(' ')[0]}<br />
              <span className="text-neutral-300 dark:text-neutral-800">Dashboard</span>
            </h1>
            <p className="text-xs sm:text-sm text-neutral-500 font-medium max-w-md">Manage orders, track dispatches & shipments, and reorder stock.</p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex gap-2 sm:gap-4"
          >
            <Button
              onClick={handleDownloadHistory}
              className="h-11 sm:h-16 px-4 sm:px-8 rounded-xl sm:rounded-2xl bg-white border-2 border-neutral-100 dark:bg-neutral-900 dark:border-neutral-800 text-neutral-900 dark:text-white font-black uppercase text-[9px] sm:text-xs tracking-widest shadow-sm hover:bg-neutral-50"
            >
              <Download className="w-4 h-4 sm:w-5 sm:h-5 mr-2 text-red-600" />
              <span className="sm:hidden">Report</span>
              <span className="hidden sm:inline">Download Report</span>
            </Button>
            <Button
              onClick={() => navigate('/')}
              className="h-11 sm:h-16 px-4 sm:px-8 rounded-xl sm:rounded-2xl bg-black text-white dark:bg-white dark:text-black font-black uppercase text-[9px] sm:text-xs tracking-widest shadow-md"
            >
              <span className="hidden sm:inline">New Procurement </span>
              <span className="sm:hidden">Order Now</span>
              <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5 sm:ml-2" />
            </Button>
          </motion.div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex gap-2 mb-5 sm:mb-10 overflow-x-auto pb-1 no-scrollbar">
          {[
            { id: 'overview', label: 'Overview', icon: LayoutDashboard },
            { id: 'orders', label: 'Orders & Shipments', icon: History },
            { id: 'feedback', label: 'Feedback', icon: MessageSquare, badge: unreadFeedbackCount },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 sm:gap-3 px-5 sm:px-8 py-2.5 sm:py-4 rounded-xl sm:rounded-2xl font-black uppercase text-[9px] sm:text-[10px] tracking-widest transition-all whitespace-nowrap ${activeTab === tab.id
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-black shadow-lg shadow-black/10'
                  : 'bg-white text-neutral-400 hover:text-neutral-900 dark:bg-neutral-900 dark:hover:text-white'
                }`}
            >
              <tab.icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> {tab.label}
              {tab.badge > 0 && (
                <span className="ml-1 bg-red-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full">{tab.badge}</span>
              )}
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait">
          {activeTab === 'overview' && (
            <motion.div
              key="overview"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-12"
            >
              {/* Stats Grid - All Clickable */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-6">
                <StatCard
                  icon={Package}
                  label="Total Orders"
                  value={stats?.total_orders || orders.length}
                  color="text-blue-500"
                  onClick={() => { setActiveTab('orders'); setStatusFilter('all'); }}
                  subtitle="Click to view all"
                />
                <StatCard
                  icon={Clock}
                  label="Pending"
                  value={stats?.processing_orders || statusCounts.processing}
                  color="text-amber-500"
                  onClick={() => { setActiveTab('orders'); setStatusFilter('processing'); }}
                  subtitle="Processing orders"
                />
                <StatCard
                  icon={CheckCircle}
                  label="Confirmed"
                  value={stats?.confirmed_orders ?? statusCounts.confirmed}
                  color="text-blue-600"
                  onClick={() => { setActiveTab('orders'); setStatusFilter('confirmed'); }}
                  subtitle="In production / queue"
                />
                <StatCard
                  icon={Truck}
                  label="Shipped"
                  value={stats?.shipped_orders ?? statusCounts.shipped}
                  color="text-emerald-500"
                  onClick={() => { setActiveTab('orders'); setStatusFilter('shipped'); }}
                  subtitle="Dispatched with LR"
                />
                <StatCard
                  icon={XCircle}
                  label="Cancelled"
                  value={stats?.cancelled_orders ?? statusCounts.cancelled}
                  color="text-rose-500"
                  onClick={() => { setActiveTab('orders'); setStatusFilter('cancelled'); }}
                  subtitle="Cancelled orders"
                />
              </div>

              {/* Recent Orders Section */}
              <div>
                <div className="flex items-center justify-between mb-4 sm:mb-8">
                  <h2 className="text-lg sm:text-2xl font-black uppercase tracking-tighter text-neutral-900 dark:text-white">Recent Orders</h2>
                  <button
                    onClick={() => setActiveTab('orders')}
                    className="text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-red-600 hover:tracking-[0.2em] transition-all"
                  >
                    View All Orders →
                  </button>
                </div>
                {orders.length === 0 ? (
                  <div className="text-center py-16 border-2 border-dashed border-neutral-100 dark:border-neutral-800 rounded-3xl">
                    <ShoppingBag className="w-10 h-10 text-neutral-200 dark:text-neutral-800 mx-auto mb-4" />
                    <p className="text-sm font-black uppercase tracking-widest text-neutral-400 mb-2">No orders yet</p>
                    <p className="text-xs text-neutral-400 mb-6">Place your first order to get started</p>
                    <Button onClick={() => navigate('/')} className="bg-black text-white dark:bg-white dark:text-black font-black uppercase text-xs tracking-widest rounded-2xl px-8 h-12">
                      Browse Catalogue
                    </Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:gap-6">
                    {orders.slice(0, 5).map(order => (
                      <OrderItem key={order.id} order={order} />
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {activeTab === 'orders' && (
            <motion.div
              key="orders"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              {/* Status Filter Chips */}
              <div className="flex gap-2 overflow-x-auto pb-2 mb-6 no-scrollbar">
                {[
                  { id: 'all', label: 'All Orders' },
                  { id: 'processing', label: 'Processing' },
                  { id: 'confirmed', label: 'Confirmed' },
                  { id: 'shipped', label: 'Shipped' },
                  { id: 'cancelled', label: 'Cancelled' },
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`flex items-center gap-2 px-4 sm:px-6 py-2 sm:py-3 rounded-xl sm:rounded-2xl text-xs font-black uppercase tracking-wider transition-all whitespace-nowrap border ${
                      statusFilter === tab.id
                        ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-black dark:border-white shadow-sm'
                        : 'bg-white text-neutral-500 border-neutral-200 hover:border-neutral-400 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-400'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${
                      statusFilter === tab.id
                        ? 'bg-white/20 text-white dark:bg-black/20 dark:text-black'
                        : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300'
                    }`}>
                      {statusCounts[tab.id] || 0}
                    </span>
                  </button>
                ))}
              </div>

              {/* Title and Search Header */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4 sm:mb-8">
                <div>
                  <h2 className="text-lg sm:text-2xl font-black uppercase tracking-tighter text-neutral-900 dark:text-white">
                    {statusFilter === 'all' ? 'All Orders' : `${statusFilter} Orders`}
                  </h2>
                  <p className="text-[11px] font-bold text-neutral-400 uppercase tracking-widest">
                    Showing {filteredOrders.length} of {orders.length} orders
                  </p>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="text"
                    placeholder="Search order #, LR #, item..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="h-10 sm:h-12 w-full sm:w-64 pl-9 sm:pl-12 pr-4 rounded-xl bg-white border border-neutral-200 dark:border-neutral-700 dark:bg-neutral-900 text-[10px] font-bold uppercase tracking-widest focus:outline-none focus:border-neutral-500"
                  />
                </div>
              </div>

              {filteredOrders.length === 0 ? (
                <div className="text-center py-16 bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-100 dark:border-neutral-800">
                  <Search className="w-10 h-10 text-neutral-200 dark:text-neutral-800 mx-auto mb-4" />
                  <p className="text-sm font-black uppercase tracking-widest text-neutral-400">
                    {searchQuery ? 'No orders match your search' : `No ${statusFilter === 'all' ? '' : statusFilter} orders found`}
                  </p>
                  {statusFilter !== 'all' && (
                    <Button onClick={() => setStatusFilter('all')} variant="outline" className="mt-4 text-xs font-black uppercase">
                      View All Orders
                    </Button>
                  )}
                  {statusFilter === 'all' && !searchQuery && (
                    <Button onClick={() => navigate('/')} className="mt-6 bg-black text-white dark:bg-white dark:text-black font-black uppercase text-xs tracking-widest rounded-2xl px-8 h-12">
                      Browse Catalogue
                    </Button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:gap-6">
                  {filteredOrders.map(order => (
                    <OrderItem key={order.id} order={order} />
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {activeTab === 'feedback' && (
            <motion.div
              key="feedback"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <div className="mb-4 sm:mb-8">
                <h2 className="text-lg sm:text-2xl font-black uppercase tracking-tighter text-neutral-900 dark:text-white">My Feedback</h2>
                <p className="text-[11px] font-bold text-neutral-400 uppercase tracking-widest">Replies from the team appear here</p>
              </div>

              {feedbacks.length === 0 ? (
                <div className="text-center py-16 bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-100 dark:border-neutral-800">
                  <MessageSquare className="w-10 h-10 text-neutral-200 dark:text-neutral-800 mx-auto mb-4" />
                  <p className="text-sm font-black uppercase tracking-widest text-neutral-400">No feedback yet</p>
                  <p className="text-xs text-neutral-400 mt-2">Open any product page to send feedback.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:gap-6">
                  {feedbacks.map(item => (
                    <div key={item.id} className="p-4 sm:p-6 rounded-3xl bg-white dark:bg-neutral-900 border border-neutral-100 dark:border-neutral-800">
                      <div className="flex justify-between items-start gap-3 mb-3">
                        <div>
                          <h4 className="font-black text-neutral-900 dark:text-white">{item.product_name || 'Product'}</h4>
                          <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">{new Date(item.created_at).toLocaleString()}</p>
                        </div>
                        {item.product_id && (
                          <button onClick={() => navigate(`/product/${item.product_id}`)} className="text-[10px] font-black uppercase tracking-widest text-neutral-400 hover:text-neutral-900 dark:hover:text-white flex items-center gap-1">
                            View <ChevronRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="mr-6 p-3 rounded-2xl bg-neutral-50 dark:bg-black border border-neutral-100 dark:border-neutral-800">
                          <p className="text-sm text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap">{item.feedback_text}</p>
                          <p className="text-[10px] font-bold text-neutral-400 mt-1">You</p>
                        </div>
                        {(item.replies || []).map((r, idx) => (
                          <div key={idx} className={`p-3 rounded-2xl border ${r.role === 'distributor' ? 'mr-6 bg-neutral-50 dark:bg-black border-neutral-100 dark:border-neutral-800' : 'ml-6 bg-emerald-50 dark:bg-emerald-900/10 border-emerald-100 dark:border-emerald-900/30'}`}>
                            <p className="text-sm text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap">{r.text}</p>
                            <p className="text-[10px] font-bold text-neutral-400 mt-1">
                              {r.role === 'distributor' ? 'You' : `Priority Bags · ${r.by}`} • {new Date(r.created_at).toLocaleString()}
                            </p>
                          </div>
                        ))}
                      </div>

                      <div className="mt-3 flex gap-2 items-end">
                        <textarea
                          value={feedbackReplies[item.id] || ''}
                          onChange={(e) => setFeedbackReplies(prev => ({ ...prev, [item.id]: e.target.value }))}
                          placeholder="Write a reply..."
                          rows={2}
                          maxLength={2000}
                          className="flex-1 p-3 rounded-xl bg-white border border-neutral-200 dark:border-neutral-700 dark:bg-black text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-neutral-500 resize-none"
                        />
                        <Button
                          onClick={() => handleFeedbackReply(item.id)}
                          disabled={sendingReplyId === item.id || !(feedbackReplies[item.id] || '').trim()}
                          className="h-11 px-4 rounded-xl bg-black text-white dark:bg-white dark:text-black font-black uppercase text-[10px] tracking-widest"
                        >
                          {sendingReplyId === item.id ? 'Sending...' : <>Reply <Send className="w-3 h-3 ml-1" /></>}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {selectedOrder && (
            <OrderDetailModal
              order={selectedOrder}
              onClose={() => setSelectedOrder(null)}
            />
          )}
        </AnimatePresence>
      </main>

      <Footer />
    </div>
  );
};

export default DistributorDashboard;
