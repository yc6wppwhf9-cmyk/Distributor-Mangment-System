import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Package, Users, ShoppingBag, IndianRupee, Plus, Trash2, Download, Upload, Search, ChevronRight, ChevronDown, MoreVertical, ShieldAlert, Calendar, Filter, Pencil, Folder, Zap, MessageSquare, LayoutDashboard, ImagePlus, Activity, TrendingUp, AlertTriangle, AreaChart as AreaChartIcon, X, Printer, Settings, UserCog } from 'lucide-react';
import { AreaChart, Area, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar, Cell, PieChart, Pie } from 'recharts';
import { motion } from 'framer-motion';
import Navbar from '../components/Navbar';
import api, { getImgUrl } from '@/utils/api';
import { isSuperAdmin, getUser } from '@/utils/auth';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';

// Define the strict category structure from user request
const CATEGORY_STRUCTURE = {
  'backpacks': { label: 'Backpack', sub: ['School', 'College', 'Laptop'] },
  'travelling-bag': { label: 'Luggage', sub: ['Duffle', 'Trekking', 'Travelling Bag'] },
  'accessories': { label: 'Accessories', sub: ['Collection Bag', 'File Bag', 'Hand Bag', 'Pouches', 'Lunch Bags', 'Shopping Bag'] }
};

const COLOR_HEX_MAP = {
  'PINK': '#F472B6', 'TURQUOISE BLUE': '#2DD4BF', 'RED': '#EF4444', 'DARK GREY': '#545454',
  'NAVY BLUE': '#032A6D', 'ROYAL BLUE': '#1D4ED8', 'YELLOW': '#FACC15', 'BLACK': '#000000',
  'DARK GREEN': '#004D13', 'MINT GREEN': '#6EE7B7', 'LIGHT PINK': '#FBCFE8', 'LAVENDER': '#A78BFA',
  'BEIGE': '#F5F5DC', 'ARCTIC BLUE': '#93C5FD', 'SKY BLUE': '#7DD3FC', 'AIRPORT BLUE': '#60A5FA',
  'BLUSH PINK': '#F9A8D4', 'NEON ORANGE': '#FF5F1F', 'NEON GREEN': '#39FF14', 'LIGHT GREY': '#D1D5DB',
  'FUTURE DUSK': '#483D8B', 'PLUM': '#8E4585', 'MAROON': '#800000', 'BROWN': '#A52A2A',
  'GREY': '#6B7280', 'WHITE': '#FFFFFF', 'OLIVE': '#808000', 'TAN': '#D2B48C', 'ORANGE': '#FB923C',
  'PURPLE': '#7E22CE', 'STANDARD': '#94A3B8', 'CREAM': '#FFFDD0'
};

const COLOR_MAP = {
  "PNK": "PINK", "TBL": "TEAL BLUE", "RD": "RED", "DGR": "DARK GREY",
  "NBL": "NAVY BLUE", "RBL": "ROYAL BLUE", "YLW": "YELLOW", "BLK": "BLACK",
  "DGRN": "DARK GREEN", "MGRN": "MOSS GREEN", "LPNK": "LIGHT PINK",
  "LVD": "LAVENDER", "BEIG": "BEIGE", "ARBL": "ARCTIC BLUE",
  "SBL": "SKY BLUE", "ABL": "ASH BLUE", "BPNK": "BABY PINK",
  "N ORNG": "NEON ORANGE", "NORNG": "NEON ORANGE",
  "N GRN": "NEON GREEN", "NGRN": "NEON GREEN",
  "L P GRN": "LIGHT PARROT GREEN", "LPGRN": "LIGHT PARROT GREEN",
  "LGR": "LIGHT GREY", "FD": "FUTURE DUSK", "L FD": "LIGHT FUTURE DUSK",
  "LFD": "LIGHT FUTURE DUSK", "PLM": "PLUM", "MRON": "MAROON",
  "BRWN": "BROWN", "MUD BRWN": "MUD BROWN", "MUDBRWN": "MUD BROWN"
};

const getColorBackground = (name, fallback) => {
  if (!name) return fallback || '#ccc';
  const cleanName = name.toUpperCase().trim();

  // Handle combinations like "BLACK + RED"
  if (cleanName.includes('+')) {
    const parts = cleanName.split('+').map(p => p.trim());
    const colors = parts.map(p => COLOR_HEX_MAP[p] || COLOR_HEX_MAP[COLOR_MAP[p]] || p.toLowerCase());

    if (colors.length >= 2) {
      const step = 100 / colors.length;
      let gradient = `linear-gradient(135deg`;
      colors.forEach((col, i) => {
        gradient += `, ${col} ${i * step}%, ${col} ${(i + 1) * step}%`;
      });
      gradient += `)`;
      return gradient;
    }
  }

  return COLOR_HEX_MAP[cleanName] || COLOR_HEX_MAP[COLOR_MAP[cleanName]] || fallback || cleanName.toLowerCase();
};

const ConfirmDialog = ({ open, onOpenChange, title, description, onConfirm, type = 'danger' }) => {
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    setLoading(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(val) => !loading && onOpenChange(val)}>
      <DialogContent className="max-w-md rounded-[32px] p-8 text-center border-none shadow-2xl bg-white dark:bg-black">
        <div className={`mx-auto w-20 h-20 rounded-3xl flex items-center justify-center mb-6 ${type === 'danger' ? 'bg-red-50 text-red-500' : 'bg-blue-50 text-blue-500'}`}>
          {loading ? <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-current" /> : (type === 'danger' ? <ShieldAlert className="w-10 h-10" /> : <Package className="w-10 h-10" />)}
        </div>
        <h3 className="text-2xl font-black text-neutral-900 dark:text-neutral-100 mb-2">{title}</h3>
        <p className="text-neutral-500 font-medium mb-10 leading-relaxed">{description}</p>
        <div className="flex gap-4">
          <Button disabled={loading} variant="outline" className="flex-1 h-14 rounded-2xl font-bold border-2 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={loading} className={`flex-1 h-14 rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg ${type === 'danger' ? 'bg-red-600 hover:bg-red-700 shadow-red-100' : 'bg-black hover:bg-neutral-900 shadow-black/10'}`} onClick={handleConfirm}>
            {loading ? 'Processing...' : (type === 'danger' ? 'Confirm' : 'Proceed')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const AdminDashboard = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavRef = useRef(null);
  const [stats, setStats] = useState({});
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [distributors, setDistributors] = useState([]);
  const [warehouseUsers, setWarehouseUsers] = useState([]);
  const [salesPersons, setSalesPersons] = useState([]);
  const [managementUsers, setManagementUsers] = useState([]);
  const [usersSubTab, setUsersSubTab] = useState('warehouse');
  const [userSearch, setUserSearch] = useState('');
  const [selectedDistIds, setSelectedDistIds] = useState([]);
  const [bulkSalespersonId, setBulkSalespersonId] = useState('');
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [distDialogOpen, setDistDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [editingDistributor, setEditingDistributor] = useState(null);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryForm, setCategoryForm] = useState({ name: '', description: '', image: '', catalog_url: '', sub_category_catalogs: {} });
  const [confirmState, setConfirmState] = useState({ open: false, title: '', description: '', onConfirm: () => { }, type: 'danger' });
  const [dateFilter, setDateFilter] = useState({ start: '', end: '' });
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [editingPriceOrder, setEditingPriceOrder] = useState(null);
  const [newPrice, setNewPrice] = useState('');
  const [banners, setBanners] = useState([]);
  const [bannerDialogOpen, setBannerDialogOpen] = useState(false);
  const [editingBanner, setEditingBanner] = useState(null);
  const [bannerForm, setBannerForm] = useState({ url: '', title: '', subtitle: '', tag: '', active: true });
  const [feedbacks, setFeedbacks] = useState([]);
  const [feedbackReplies, setFeedbackReplies] = useState({});
  const [sendingReplyId, setSendingReplyId] = useState(null);
  const [advancedAnalytics, setAdvancedAnalytics] = useState(null);
  const [settingsSection, setSettingsSection] = useState('security');
  const [selectedProducts, setSelectedProducts] = useState([]);
  const [analyticsDateFilter, setAnalyticsDateFilter] = useState({ start: '', end: '' });
  const [editingQty, setEditingQty] = useState(null); // { orderId, productId, color, quantity }

  const triggerConfirm = (title, description, onConfirm, type = 'danger') => {
    setConfirmState({ open: true, title, description, onConfirm, type });
  };
  const [subCategoryFilter, setSubCategoryFilter] = useState('all');
  const [productSearch, setProductSearch] = useState('');
  const filteredProducts = React.useMemo(() => {
    return products.filter(p => {
      const matchesSearch = !productSearch ||
        (p.name?.toLowerCase().includes(productSearch.toLowerCase())) ||
        (p.design_group?.toLowerCase().includes(productSearch.toLowerCase()));
      const matchesSub = subCategoryFilter === 'all' || p.sub_category === subCategoryFilter;
      return matchesSearch && matchesSub;
    });
  }, [products, productSearch, subCategoryFilter]);

  const [distributorForm, setDistributorForm] = useState({
    name: '', email: '', password: '',
    address: '', city: '', state: '', pincode: '', phone: '',
    zone: '', gst_number: '', role: 'distributor',
    salesperson_id: '', salesperson_name: ''
  });
  const [productForm, setProductForm] = useState({
    name: '', category: 'backpacks', sub_category: '', design_group: '',
    description: '',
    mrp: '', discount_percentage: 67.75, special_discount: 0, price: '', stock: '', images: '', features: '',
    is_upcoming: false, is_featured: false, is_new: false,
    colors: [],
    // Technical specifications
    material: '', pocket_compartment: '', main_compartment: '', laptop_compartment: '',
    rain_cover: '', dimension: '', height: '', liter_capacity: '',
    next_stock_date: ''
  });

  useEffect(() => {
    const m = parseFloat(productForm.mrp) || 0;
    const s = parseFloat(productForm.special_discount) || 0;
    // Base discount is always 67.75. If special is added, it builds on top.
    const totalDiscount = 67.75 + s;
    const p = m - (m * totalDiscount / 100);
    // Round to nearest integer and format
    const roundedPrice = Math.round(p);
    setProductForm(prev => ({ ...prev, price: roundedPrice.toString(), discount_percentage: 67.75 }));
  }, [productForm.mrp, productForm.special_discount]);
  const [passwordForm, setPasswordForm] = useState({ old: '', new: '', confirm: '' });
  const [newAdminForm, setNewAdminForm] = useState({ name: '', email: '', password: '' });
  const [adminUsers, setAdminUsers] = useState([]);
  const [maintenance, setMaintenance] = useState({ enabled: false, message: '' });

  useEffect(() => { setSelectedProducts([]); loadData(); }, [activeTab, analyticsDateFilter, usersSubTab]);

  useEffect(() => {
    const handler = (e) => { if (mobileNavRef.current && !mobileNavRef.current.contains(e.target)) setMobileNavOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const sRes = await api.get('/stats').catch(() => ({ data: {} }));
      setStats(sRes.data || {});

      if (activeTab === 'orders') {
        const [ordRes, prodRes] = await Promise.all([
          api.get('/orders', { params: { limit: 500 } }).catch(err => { toast.error("Orders load failed"); return { data: [] }; }),
          api.get('/products?include_out_of_stock=true') // Fetch products for name lookup
        ]);
        setOrders(Array.isArray(ordRes.data) ? ordRes.data : []);
        setProducts(Array.isArray(prodRes.data) ? prodRes.data : []);
      } else if (activeTab === 'products') {
        const res = await api.get('/products?include_out_of_stock=true').catch(err => { toast.error("Products load failed"); return { data: [] }; });
        setProducts(Array.isArray(res.data) ? res.data : []);
      } else if (activeTab === 'distributors') {
        const [distRes, spRes] = await Promise.all([
          api.get('/admin/users', { params: { role: 'distributor' } }).catch(() => ({ data: [] })),
          api.get('/admin/users', { params: { role: 'sales' } }).catch(() => ({ data: [] })),
        ]);
        setDistributors(Array.isArray(distRes.data) ? distRes.data : []);
        setSalesPersons(Array.isArray(spRes.data) ? spRes.data : []);
      } else if (activeTab === 'users') {
        const res = await api.get('/admin/users', { params: { role: usersSubTab } }).catch(err => { toast.error("Users load failed"); return { data: [] }; });
        const userData = Array.isArray(res.data) ? res.data : [];
        if (usersSubTab === 'warehouse') setWarehouseUsers(userData);
        else if (usersSubTab === 'sales') setSalesPersons(userData);
        else setManagementUsers(userData);
      }

      const catRes = await api.get('/categories').catch(() => ({ data: [] }));
      setCategories(Array.isArray(catRes.data) ? catRes.data : []);

      if (activeTab === 'marketing') {
        const banRes = await api.get('/banners/all').catch(() => ({ data: [] }));
        setBanners(Array.isArray(banRes.data) ? banRes.data : []);
      }
      if (activeTab === 'feedback') {
        const feedRes = await api.get('/admin/feedbacks').catch(() => ({ data: [] }));
        setFeedbacks(Array.isArray(feedRes.data) ? feedRes.data : []);
      }
      if (activeTab === 'analytics') {
        const params = {};
        if (analyticsDateFilter.start) params.start = analyticsDateFilter.start;
        if (analyticsDateFilter.end) params.end = analyticsDateFilter.end;
        const anaRes = await api.get('/admin/advanced-analytics', { params }).catch((err) => {
          console.error("Analytics fetch error:", err);
          return { data: null };
        });
        setAdvancedAnalytics(anaRes.data);
      }
    } finally { setLoading(false); }
  };

  const handleProductSubmit = async (e) => {
    e.preventDefault();
    const tid = toast.loading(editingProduct ? 'Updating product...' : 'Creating product...');
    try {
      const featuresArray = [];
      if (productForm.material) featuresArray.push(`Material: ${productForm.material}`);
      if (productForm.pocket_compartment) featuresArray.push(`Compartments: ${productForm.pocket_compartment}`);
      if (productForm.laptop_compartment) featuresArray.push(`Laptop Space: ${productForm.laptop_compartment}`);
      if (productForm.rain_cover) featuresArray.push(`Rain Cover: ${productForm.rain_cover}`);
      if (productForm.dimension) featuresArray.push(`Size: ${productForm.dimension}`);
      if (productForm.height) featuresArray.push(`Height: ${productForm.height}`);
      if (productForm.main_compartment) featuresArray.push(`Main Compartment: ${productForm.main_compartment}`);

      if (productForm.features && typeof productForm.features === 'string') {
        const additionalFeatures = productForm.features.split(',').map(s => s.trim()).filter(s => s);
        featuresArray.push(...additionalFeatures);
      }

      // Ensure numeric values are safe
      const safeMrp = parseFloat(productForm.mrp) || 0;
      const safePrice = parseFloat(productForm.price) || 0;
      const safeStock = parseInt(productForm.stock) || 0;
      const safeDiscount = parseFloat(productForm.discount_percentage) || 0;

      const formData = {
        ...productForm,
        mrp: safeMrp,
        price: safePrice,
        stock: safeStock,
        discount_percentage: safeDiscount,
        images: productForm.images && typeof productForm.images === 'string'
          ? productForm.images.split(',').map(s => s.trim()).filter(s => s && s.length > 0)
          : (Array.isArray(productForm.images) ? productForm.images : []),
        features: featuresArray,
        colors: productForm.colors,
        description: productForm.description || "",
        next_stock_date: productForm.next_stock_date
      };

      console.log('Submitting Product Payload:', formData);

      if (editingProduct) {
        await api.put(`/products/${editingProduct.id}`, formData);
        toast.success('Product updated!', { id: tid });
      } else {
        await api.post('/products', formData);
        toast.success('Product created!', { id: tid });
      }
      setDialogOpen(false);
      setEditingProduct(null);
      loadData();
    } catch (err) {
      console.error("Product operation failed:", err);
      let errorMsg = err.response?.data?.detail || err.message || (editingProduct ? 'Failed to update product' : 'Failed to create product');

      // Handle Pydantic/Backend validation errors which might be objects or arrays
      if (typeof errorMsg === 'object') {
        if (Array.isArray(errorMsg)) {
          // Join multiple error messages
          errorMsg = errorMsg.map(e => e.msg || JSON.stringify(e)).join(', ');
        } else {
          // Handle single object error
          errorMsg = errorMsg.msg || JSON.stringify(errorMsg);
        }
      }

      toast.error(errorMsg, { id: tid, duration: 5000 });
    }
  };

  const handleUpdateOrderStatus = async (orderId, newStatus) => {
    try {
      await api.put(`/orders/${orderId}/status`, null, { params: { status: newStatus } });
      toast.success(`Order status updated to ${newStatus}`);
      loadData();
    } catch (err) { toast.error("Failed to update status"); }
  };

  const handleTogglePunch = async (orderId, isPunched) => {
    try {
      await api.put(`/orders/${orderId}/punch`, { is_punched: isPunched });
      toast.success(isPunched ? "Marked as Punched" : "Marked as Un-Punched");
      loadData();
    } catch (err) {
      toast.error("Failed to update sync status");
    }
  };

  const handleUpdateOrderPrice = async () => {
    if (!editingPriceOrder || !newPrice) return;
    try {
      await api.put(`/orders/${editingPriceOrder.id}/status`, null, { params: { total_amount: newPrice } });
      toast.success(`Order price updated to ₹${newPrice}`);
      setEditingPriceOrder(null);
      setNewPrice('');
      loadData();
    } catch (err) { toast.error("Failed to update price"); }
  };

  const handleDownloadOrdersExcel = async () => {
    const tid = toast.loading('Generating Item-wise Excel Report...');
    try {
      const response = await api.get('/reports/orders/excel', {
        params: {
          start: dateFilter.start,
          end: dateFilter.end
        },
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Priority_Orders_${new Date().toISOString().split('T')[0]}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success('Report downloaded!', { id: tid });
    } catch (err) {
      toast.error('Failed to generate report', { id: tid });
    }
  };

  const handleUpdateOrderItemQty = async () => {
    if (!editingQty) return;
    const tid = toast.loading('Updating quantity...');
    try {
      await api.put(`/orders/${editingQty.orderId}/items/quantity`, {
        product_id: editingQty.productId,
        color: editingQty.color,
        quantity: editingQty.quantity,
        remark: editingQty.remark || undefined
      });
      toast.success('Quantity updated!', { id: tid });
      setEditingQty(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update quantity', { id: tid });
    }
  };

  const handlePrintSummary = (order) => {
    const printWindow = window.open('', '_blank');

    // Aggregate items by product for print
    const aggregated = {};
    order.items?.forEach(item => {
      if (!aggregated[item.product_id]) {
        aggregated[item.product_id] = { ...item, quantity: 0 };
      }
      aggregated[item.product_id].quantity += item.quantity;
    });
    const aggregatedItems = Object.values(aggregated);

    const itemsHtml = aggregatedItems.map(item => {
      const prod = products.find(p => p.id === item.product_id);
      return `
            <tr>
              <td style="padding: 12px; border-bottom: 1px solid #f1f5f9; font-weight: 500;">${prod ? prod.name : 'Unknown Article'}</td>
              <td style="padding: 12px; border-bottom: 1px solid #f1f5f9; text-align: center;">${item.quantity}</td>
              <td style="padding: 12px; border-bottom: 1px solid #f1f5f9; text-align: right;">₹${Math.round(item.price || 0).toLocaleString()}</td>
              <td style="padding: 12px; border-bottom: 1px solid #f1f5f9; text-align: right; font-weight: 700;">₹${Math.round((item.price || 0) * item.quantity).toLocaleString()}</td>
            </tr>
          `;
    }).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>Order Summary - ${order.order_number}</title>
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');
            body { font-family: 'Plus Jakarta Sans', sans-serif; color: #0f172a; padding: 40px; line-height: 1.5; }
            .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 48px; border-bottom: 2px solid #f8fafc; padding-bottom: 24px; }
            .logo-container { display: flex; flex-direction: column; gap: 8px; }
            .logo-img { height: 40px; width: auto; object-fit: contain; }
            .company-name { font-size: 10px; font-weight: 800; color: #64748b; letter-spacing: 0.05em; text-transform: uppercase; }
            .order-summary-title { font-size: 24px; font-weight: 900; color: #0f172a; text-transform: uppercase; letter-spacing: -0.02em; text-align: right; }
            
            .details { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-bottom: 48px; }
            .section-label { color: #94a3b8; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 12px; }
            .info-block { background: #f8fafc; padding: 24px; border-radius: 16px; border: 1px solid #f1f5f9; }
            
            table { width: 100%; border-collapse: collapse; margin-bottom: 32px; }
            th { text-align: left; padding: 12px; background: #0f172a; color: white; text-transform: uppercase; font-size: 10px; font-weight: 800; letter-spacing: 0.05em; }
            th:first-child { border-radius: 8px 0 0 8px; }
            th:last-child { border-radius: 0 8px 8px 0; }
            
            .total-container { border-top: 2px solid #0f172a; padding-top: 24px; text-align: right; }
            .total-label { color: #64748b; font-size: 12px; font-weight: 700; text-transform: uppercase; }
            .total-value { font-size: 32px; font-weight: 900; color: #0f172a; margin-top: 4px; }
            
            .footer-note { margin-top: 64px; text-align: center; color: #94a3b8; font-size: 12px; font-weight: 500; font-style: italic; background: #fffbeb; border: 1px solid #fef3c7; padding: 16px; border-radius: 12px; color: #92400e; }
            @media print {
              body { padding: 20px; }
              .info-block { background: #f8fafc !important; -webkit-print-color-adjust: exact; }
              th { background: #0f172a !important; color: white !important; -webkit-print-color-adjust: exact; }
              .footer-note { background: #fffbeb !important; -webkit-print-color-adjust: exact; }
            }
          </style>
        </head>
        <body onload="window.print()">
          <div class="header">
            <div class="logo-container">
              <img src="/pdf logo.png" class="logo-img" onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
              <div style="display:none;">
                <span style="font-size: 24px; font-weight: 900; color: #0f172a; letter-spacing: -0.05em;">PRIORITY BAGS</span>
              </div>
              <div class="company-name" style="margin-top: 4px;">High Spirit Commercial Ventures Pvt. Ltd</div>
            </div>
            <div class="order-summary-title">Order Summary</div>
          </div>

          <div class="details">
            <div class="info-block">
              <div class="section-label">Party Information</div>
              <strong style="font-size: 16px;">${order.user_name}</strong><br>
              <span style="color: #475569; font-size: 14px;">
                ${order.shipping_address?.address || '-'}<br>
                ${order.shipping_address?.city || ''}, ${order.shipping_address?.state || ''} ${order.shipping_address?.pincode || ''}
              </span>
            </div>
            <div class="info-block" style="text-align: right;">
              <div class="section-label">Order Details</div>
              <div style="margin-bottom: 8px;"><b style="color: #64748b;">Order Ref Number:</b> <span style="font-weight: 700;">${order.order_number}</span></div>
              <div style="margin-bottom: 8px;"><b style="color: #64748b;">Order Date:</b> <span style="font-weight: 700;">${new Date(order.created_at).toLocaleDateString('en-GB')}</span></div>
              <div><b style="color: #64748b;">Status:</b> <span style="font-weight: 800; color: #ca8a04; text-transform: uppercase;">${order.status}</span></div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="padding-left: 20px;">Article Name</th>
                <th style="text-align: center;">Quantity</th>
                <th style="text-align: right;">Rate</th>
                <th style="text-align: right; padding-right: 20px;">Amount</th>
              </tr>
            </thead>
            <tbody>${itemsHtml}</tbody>
          </table>

          <div class="total-container">
            <div class="total-label">Total Order Value</div>
            <div class="total-value">₹${Math.round(order.total_amount).toLocaleString()}</div>
          </div>

          <div class="footer-note">
            Note: This is a system generated order summary.
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleBannerSubmit = async (e) => {
    e.preventDefault();
    const tid = toast.loading(editingBanner ? 'Updating banner...' : 'Creating banner...');
    try {
      if (editingBanner) {
        await api.put(`/banners/${editingBanner.id}`, bannerForm);
        toast.success('Banner updated!', { id: tid });
      } else {
        await api.post('/banners', bannerForm);
        toast.success('Banner created!', { id: tid });
      }
      setBannerDialogOpen(false);
      setEditingBanner(null);
      loadData();
    } catch (err) { toast.error('Operation failed', { id: tid }); }
  };

  const handleEditBanner = (ban) => {
    setEditingBanner(ban);
    setBannerForm(ban);
    setBannerDialogOpen(true);
  };

  const handleDeleteBanner = async (id) => {
    if (!window.confirm("Delete this banner?")) return;
    try {
      await api.delete(`/banners/${id}`);
      toast.success("Banner removed");
      loadData();
    } catch (err) { toast.error("Delete failed"); }
  };

  const handleEditProduct = (p) => {
    const material = p.features?.find(f => f.includes('Material'))?.split(': ')[1] || '';
    const dim = p.features?.find(f => f.includes('Size'))?.split(': ')[1] || '';
    const pc_find = p.features?.find(f => f.includes('Compartment') && !f.includes('Laptop') && !f.includes('Main'));
    const pc = pc_find ? pc_find.split(': ')[1] || '' : '';
    const lc = p.features?.find(f => f.includes('Laptop'))?.split(': ')[1] || '';
    const rc = p.features?.find(f => f.includes('Rain'))?.split(': ')[1] || '';
    const height = p.features?.find(f => f.includes('Height'))?.split(': ')[1] || '';
    const mc = p.features?.find(f => f.includes('Main Compartment'))?.split(': ')[1] || '';

    setProductForm({
      name: p.name,
      category: p.category,
      sub_category: p.sub_category,
      design_group: p.design_group,
      mrp: p.mrp || p.price,
      discount_percentage: p.discount_percentage || 67.75,
      special_discount: p.special_discount || 0,
      price: p.price,
      stock: p.stock,
      images: Array.isArray(p.images) ? p.images.join(', ') : '',
      features: p.features?.filter(f => !['Material', 'Size', 'Compartment', 'Laptop', 'Rain', 'Height', 'Main'].some(k => f.includes(k))).join(', ') || '',
      is_upcoming: p.is_upcoming || false,
      is_featured: p.is_featured || false,
      is_new: p.is_new || false,
      colors: p.colors || [],
      description: p.description || '',
      material,
      dimension: dim,
      pocket_compartment: pc,
      laptop_compartment: lc,
      rain_cover: rc,
      height,
      main_compartment: mc,
      liter_capacity: p.liter_capacity || '',
      next_stock_date: p.next_stock_date || ''
    });
    setDialogOpen(true);
  };

  const handleDeleteProduct = async (id) => {
    triggerConfirm(
      'Delete Product?',
      'Are you sure you want to remove this item from the catalog? This action is permanent.',
      async () => {
        try {
          await api.delete(`/products/${id}`);
          toast.success('Product deleted');
          loadData();
        } catch (err) { toast.error('Delete failed'); }
      }
    );
  };

  const handleBulkProductDelete = async () => {
    if (selectedProducts.length === 0) return;

    triggerConfirm(
      `Delete ${selectedProducts.length} Products?`,
      `Are you sure you want to permanently delete ${selectedProducts.length} selected products? This action cannot be undone.`,
      async () => {
        const tid = toast.loading(`Deleting ${selectedProducts.length} products...`);
        try {
          await api.post('/products/bulk-delete', selectedProducts);
          toast.success(`Successfully deleted ${selectedProducts.length} products`, { id: tid });
          setSelectedProducts([]);
          loadData();
        } catch (err) {
          toast.error(err.response?.data?.detail || "Delete failed", { id: tid });
        }
      }
    );
  };

  const toggleProductSelection = (id) => {
    setSelectedProducts(prev =>
      prev.includes(id) ? prev.filter(pId => pId !== id) : [...prev, id]
    );
  };

  const handleSelectAllProducts = () => {
    if (selectedProducts.length === filteredProducts.length && filteredProducts.length > 0) {
      setSelectedProducts([]);
    } else {
      setSelectedProducts(filteredProducts.map(p => p.id));
    }
  };

  const parsePydanticErrors = (detail) => {
    if (typeof detail === 'string') return detail;
    if (!Array.isArray(detail)) return null;
    return detail.map(e => {
      const field = (e.loc?.[e.loc.length - 1] || '').toString();
      const msg = e.msg || '';
      if (field === 'pincode' || msg.includes('\\d{6}')) return 'Pincode must be exactly 6 digits';
      if (field === 'phone' || msg.includes('7,15')) return 'Enter a valid phone number (digits only)';
      if (field === 'gst_number' || msg.includes('0-9A-Z')) return 'GST number must be 15 uppercase letters/numbers';
      if (field === 'email') return 'Enter a valid email address';
      if (msg.toLowerCase().includes('missing') || msg.toLowerCase().includes('required')) return `${field || 'A field'} is required`;
      if (msg.toLowerCase().includes('pattern')) return `${field || 'A field'} format is invalid`;
      return msg;
    }).filter(Boolean).join(' • ') || null;
  };

  const handleDistributorSubmit = async (e) => {
    e.preventDefault();
    const role = distributorForm.role || 'distributor';
    const roleLabel = role === 'warehouse' ? 'Warehouse user' : role === 'sales' ? 'Sales user' : role === 'management' ? 'Management user' : 'Distributor';
    const tid = toast.loading(editingDistributor ? `Updating ${roleLabel}...` : `Adding ${roleLabel}...`);
    try {
      if (editingDistributor) {
        await api.put(`/distributor-update/${editingDistributor.id}`, { ...distributorForm, role });
        toast.success(`${roleLabel} updated!`, { id: tid });
      } else {
        await api.post('/auth/register', { ...distributorForm, role });
        toast.success(`${roleLabel} added!`, { id: tid });
      }
      setDistDialogOpen(false);
      setEditingDistributor(null);
      setDistributorForm({ name: '', email: '', password: '', address: '', city: '', state: '', pincode: '', phone: '', zone: '', gst_number: '', role: role, salesperson_id: '', salesperson_name: '' });
      loadData();
    } catch (error) {
      const msg = parsePydanticErrors(error.response?.data?.detail);
      toast.error(msg || (editingDistributor ? "Update failed" : "Registration failed"), { id: tid });
    }
  };

  const handleEditDistributor = (d) => {
    setEditingDistributor(d);
    setDistributorForm({
      name: d.name || '',
      email: d.email || '',
      password: '',
      address: d.address || '',
      city: d.city || '',
      state: d.state || '',
      pincode: d.pincode || '',
      phone: d.phone || '',
      zone: d.zone || '',
      gst_number: d.gst_number || '',
      role: d.role || 'distributor',
      salesperson_id: d.salesperson_id || '',
      salesperson_name: d.salesperson_name || ''
    });
    setDistDialogOpen(true);
  };

  const handleDeleteDistributor = async (id) => {
    triggerConfirm(
      'Remove Partner?',
      'This distributor account will be permanently deleted. They will lose all access.',
      async () => {
        try {
          await api.delete(`/admin/users/${id}`);
          toast.success('Distributor removed');
          loadData();
        } catch (err) { toast.error(err.response?.data?.detail || 'Failed to delete'); }
      }
    );
  };

  const handleCategorySubmit = async (e) => {
    e.preventDefault();
    const tid = toast.loading(editingCategory ? 'Updating category...' : 'Creating category...');
    try {
      if (editingCategory) {
        await api.put(`/categories/${editingCategory.id}`, categoryForm);
        toast.success('Category updated!', { id: tid });
      } else {
        await api.post('/categories', categoryForm);
        toast.success('Category created!', { id: tid });
      }
      setCategoryDialogOpen(false);
      setEditingCategory(null);
      setCategoryForm({ name: '', description: '', image: '' });
      loadData();
    } catch (err) {
      const msg = parsePydanticErrors(err.response?.data?.detail);
      toast.error(msg || (editingCategory ? 'Failed to update category' : 'Failed to create category'), { id: tid });
    }
  };

  const handleEditCategory = (category) => {
    setCategoryForm({ name: category.name, description: category.description, image: category.image });
    setEditingCategory(category);
    setCategoryDialogOpen(true);
  };

  const handleDeleteCategory = async (id) => {
    triggerConfirm(
      'Delete Category?',
      'Are you sure you want to remove this category? This action is permanent and will affect associated products.',
      async () => {
        try {
          await api.delete(`/categories/${id}`);
          toast.success('Category deleted');
          loadData();
        } catch (err) { toast.error(err.response?.data?.detail || 'Failed to delete category'); }
      }
    );
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (passwordForm.new !== passwordForm.confirm) return toast.error("Passwords mismatch");
    const tid = toast.loading('Updating...');
    try {
      await api.post('/auth/change-password', { old_password: passwordForm.old, new_password: passwordForm.new });
      toast.success('Updated!', { id: tid });
      setPasswordForm({ old: '', new: '', confirm: '' });
    } catch (error) { toast.error(error.response?.data?.detail || "Failed", { id: tid }); }
  };

  const loadAdminUsers = async () => {
    try {
      const res = await api.get('/admin/users', { params: { role: 'admin' } });
      setAdminUsers(Array.isArray(res.data) ? res.data : []);
    } catch {
      setAdminUsers([]);
    }
  };

  useEffect(() => {
    if (activeTab === 'settings' && settingsSection === 'admins' && isSuperAdmin()) loadAdminUsers();
  }, [activeTab, settingsSection]);

  useEffect(() => {
    if (activeTab === 'settings' && settingsSection === 'maintenance') {
      api.get('/maintenance/status').then(res => setMaintenance(res.data)).catch(() => {});
    }
  }, [activeTab, settingsSection]);

  const saveMaintenance = async (enabled) => {
    const tid = toast.loading(enabled ? 'Taking portal down...' : 'Bringing portal back...');
    try {
      const res = await api.put('/admin/maintenance', { enabled, message: maintenance.message });
      setMaintenance(res.data);
      toast.success(enabled ? 'Maintenance mode is ON' : 'Portal is live again', { id: tid });
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to update', { id: tid });
    }
  };

  const handleMakeDistributor = (u) => triggerConfirm(
    'Make Distributor?',
    `${u.name} (${u.email}) will lose admin access and become a distributor. Their password stays the same.`,
    async () => {
      const tid = toast.loading('Updating...');
      try {
        await api.put(`/admin/users/${u.id}/role`, { role: 'distributor' });
        toast.success(`${u.name} is now a distributor`, { id: tid });
        setAdminUsers(prev => prev.filter(a => a.id !== u.id));
      } catch (error) {
        toast.error(error.response?.data?.detail || 'Failed to change role', { id: tid });
      }
    }
  );

  const toggleDistSelected = (id) => setSelectedDistIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const handleBulkAssignSalesperson = async () => {
    if (selectedDistIds.length === 0 || !bulkSalespersonId) return;
    const sp = salesPersons.find(s => s.id === bulkSalespersonId);
    const tid = toast.loading('Assigning...');
    try {
      const res = await api.put('/admin/distributors/assign-salesperson', {
        distributor_ids: selectedDistIds,
        salesperson_id: bulkSalespersonId === 'none' ? null : bulkSalespersonId,
      });
      toast.success(res.data.message, { id: tid });
      setDistributors(prev => prev.map(d => selectedDistIds.includes(d.id)
        ? { ...d, salesperson_id: sp?.id || null, salesperson_name: sp?.name || null }
        : d));
      setSelectedDistIds([]);
      setBulkSalespersonId('');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to assign', { id: tid });
    }
  };

  const handleCreateAdmin = async (e) => {
    e.preventDefault();
    const tid = toast.loading('Creating Admin...');
    try {
      await api.post('/auth/register', { ...newAdminForm, role: 'admin' });
      toast.success('New Admin Created!', { id: tid });
      setNewAdminForm({ name: '', email: '', password: '' });
      loadAdminUsers();
    } catch (error) {
      const msg = parsePydanticErrors(error.response?.data?.detail);
      toast.error(msg || "Failed to create admin", { id: tid });
    }
  };

  const handleImportExcel = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const isDist = activeTab === 'distributors';
    const endpoint = isDist ? '/distributors/import' : '/products/import';
    const formData = new FormData();
    formData.append('file', file);
    const tid = toast.loading(`Importing ${isDist ? 'distributors' : 'products'}...`);
    try {
      const res = await api.post(endpoint, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      toast.success(res.data.message || 'Import successful', { id: tid });
      loadData();
    } catch (e) { toast.error(e.response?.data?.detail || 'Import failed', { id: tid }); }
    finally { e.target.value = ''; }
  };

  const handleStockUpdate = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    const tid = toast.loading('Updating stock levels...');
    try {
      let res = await api.post('/products/stock-update', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      if (res.data.needs_confirmation) {
        // The sheet is missing many products that are in stock now: it may be a partial file.
        toast.dismiss(tid);
        const names = (res.data.would_zero || []).slice(0, 15).join('\n');
        const more = (res.data.would_zero || []).length > 15 ? `\n...and ${res.data.would_zero.length - 15} more` : '';
        const ok = window.confirm(
          `${res.data.message}\n\nProducts that would be set to 0:\n${names}${more}\n\nPress OK only if this is the FULL stock file.`
        );
        if (!ok) {
          toast.success('Stock updated for products in the sheet. Missing products were left unchanged.');
          loadData();
          return;
        }
        res = await api.post('/products/stock-update', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
          params: { allow_mass_zero: true }
        });
      }
      toast.success(res.data.message || 'Stock updated', { id: tid });
      if (res.data.not_found && res.data.not_found.length > 0) {
        toast.warning(`Some items not found: ${res.data.not_found.slice(0, 3).join(', ')}...`, { duration: 5000 });
      }
      loadData();
    } catch (e) { toast.error(e.response?.data?.detail || 'Update failed', { id: tid }); }
    finally { e.target.value = ''; }
  };

  const handlePriceUpdate = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    const tid = toast.loading('Updating product prices...');
    try {
      const res = await api.post('/products/price-update', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      toast.success(res.data.message || 'Prices updated successfully', { id: tid });
      loadData();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Price update failed', { id: tid });
    }
    finally { e.target.value = ''; }
  };

  const handleDownloadReport = async () => {
    try {
      let ep = '/reports/orders/excel';
      if (activeTab === 'distributors') ep = '/reports/distributors/excel';
      if (activeTab === 'users') ep = usersSubTab === 'warehouse' ? '/reports/warehouse/excel' : usersSubTab === 'sales' ? '/reports/sales/excel' : '/reports/management/excel';
      else if (activeTab === 'products') ep = '/reports/products/excel';
      else if (activeTab === 'categories') ep = '/reports/categories/excel';
      else if (activeTab === 'orders' || activeTab === 'overview') {
        const params = new URLSearchParams();
        if (dateFilter.start) params.append('start', dateFilter.start);
        if (dateFilter.end) params.append('end', dateFilter.end);
        if (params.toString()) ep += `?${params.toString()}`;
      }

      const response = await api.get(ep, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${activeTab}_report.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (e) { toast.error("Download failed"); }
  };

  const handleDownloadTemplate = async () => {
    try {
      let ep = '/reports/products/template';
      if (activeTab === 'distributors') ep = '/reports/distributors/template';
      if (activeTab === 'users') ep = usersSubTab === 'warehouse' ? '/reports/warehouse/template' : usersSubTab === 'sales' ? '/reports/sales/template' : '/reports/management/template';
      else if (activeTab === 'price-update') ep = '/reports/price-update/template';

      const response = await api.get(ep, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${activeTab}_template.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (e) { toast.error("Template download failed"); }
  };

  /* Balanced Compression: Prevents timeout while maintaining high fidelity */
  const compressImage = (file) => {
    return new Promise((resolve) => {
      if (file.size < 500 * 1024) return resolve(file); // Don't compress small images (<500KB)

      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_SIZE = 1600; // Balanced for high quality but smaller size
          let w = img.width, h = img.height;
          if (w > h) { if (w > MAX_SIZE) { h *= MAX_SIZE / w; w = MAX_SIZE; } }
          else { if (h > MAX_SIZE) { w *= MAX_SIZE / h; h = MAX_SIZE; } }
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d', { alpha: true }).drawImage(img, 0, 0, w, h);
          // Export as WebP for superior compression (approx 30% smaller than Jpeg)
          canvas.toBlob((blob) => resolve(new File([blob], file.name.replace(/\.[^/.]+$/, "") + ".webp", { type: 'image/webp' })), 'image/webp', 0.8);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleImageUpload = async (e, isFolder = false) => {
    const files = Array.from(e.target.files);
    const imageFiles = isFolder ? files.filter(f => f.type.startsWith('image/')) : files;
    if (!imageFiles.length) return;

    const tid = toast.loading(`Processing and uploading ${imageFiles.length} images...`);
    try {
      const urls = [];
      for (const f of imageFiles) {
        // Apply high-fidelity compression to ensure the file can actually be sent
        const processedFile = await compressImage(f);
        const formData = new FormData();
        formData.append('file', processedFile);
        const res = await api.post('/upload', formData);
        urls.push(res.data.url);
      }
      if (activeTab === 'products') {
        const existing = productForm.images ? productForm.images.split(',').map(s => s.trim()).filter(s => s) : [];
        setProductForm({ ...productForm, images: [...existing, ...urls].join(', ') });
      } else if (activeTab === 'categories') {
        setCategoryForm({ ...categoryForm, image: urls[0] });
      } else if (activeTab === 'marketing') {
        setBannerForm(prev => ({ ...prev, url: urls[0] }));
      }
      toast.success('All images uploaded successfully!', { id: tid });
    } catch (err) {
      console.error("Upload error details:", err);
      toast.error('Upload failed. Try smaller files or check your connection.', { id: tid });
    }
    finally { e.target.value = ''; }
  };

  const handleBulkImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const tid = toast.loading('Uploading & Processing Zip. calculate time based on file size...');

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await api.post('/products/bulk-image-upload', formData);

      if (res.data.errors && res.data.errors.length > 0) {
        toast.warning(`Completed with ${res.data.errors.length} errors.`, { id: tid, duration: 5000 });
        console.warn(res.data.errors);
      } else {
        toast.success(res.data.message, { id: tid });
      }
      loadData(); // Refresh product list
    } catch (err) {
      console.error(err);
      toast.error('Bulk Upload Failed. Ensure zip structure is correct.', { id: tid });
    } finally {
      e.target.value = '';
    }
  };

  const handleDeleteProductImage = async (imageUrl) => {
    if (!editingProduct) {
      // If we're creating a new product, just remove from the string
      const currentImages = productForm.images.split(',').map(s => s.trim()).filter(s => s);
      const filtered = currentImages.filter(img => img !== imageUrl);
      setProductForm({ ...productForm, images: filtered.join(', ') });
      return;
    }

    if (!window.confirm("Permanently delete this image from server?")) return;

    const tid = toast.loading('Deleting image...');
    try {
      await api.delete(`/products/${editingProduct.id}/image`, { params: { image_url: imageUrl } });

      // Update local state string
      const currentImages = productForm.images.split(',').map(s => s.trim()).filter(s => s);
      const filtered = currentImages.filter(img => img !== imageUrl);
      setProductForm({ ...productForm, images: filtered.join(', ') });

      toast.success('Image wiped successfully', { id: tid });
      loadData(); // Refresh underlying data
    } catch (err) {
      toast.error('Failed to wipe image', { id: tid });
    }
  };

  const handleLocalSync = async () => {
    const path = prompt("Enter the FULL local folder path on the server where images are stored (e.g. C:\\Users\\Name\\Desktop\\Images):");
    if (!path) return;

    const tid = toast.loading(`Starting sync from: ${path}`);
    try {
      const res = await api.post('/products/sync-local-images', { folder_path: path });
      toast.success(res.data.message, { id: tid, duration: 5000 });
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.detail || "Sync failed", { id: tid });
    }
  };

  const handleFetchFromUrl = async () => {
    const urls = productForm.images.split(',').map(s => s.trim()).filter(s => s && (s.startsWith('http') || s.startsWith('\\') || s.startsWith('/') || s.includes(':')));
    if (!urls.length) return toast.error("Please paste at least one valid HTTP or UNC (\\\\) image URL first.");

    const tid = toast.loading(`Fetching ${urls.length} images...`);
    try {
      const permanentUrls = [];
      for (const url of urls) {
        if (url.includes('sharepoint.com') || url.includes('onedrive.aspx')) continue;
        try {
          const res = await api.post('/fetch-external', { url });
          permanentUrls.push(res.data.url);
        } catch (fetchErr) {
          if (url.includes('drive.google.com')) {
            toast.error("Google Drive fetch failed. Ensure file is 'Public' (Anyone with link can view).", { duration: 5000 });
          }
          throw fetchErr; // Pass up to main catch
        }
      }

      const sharePointCount = urls.filter(u => u.includes('sharepoint.com')).length;
      if (sharePointCount > 0) {
        toast.warning(`${sharePointCount} SharePoint links skipped. Please use FOLDER UPLOAD.`, { duration: 6000 });
      }

      setProductForm(prev => ({ ...prev, images: permanentUrls.join(', ') }));
      toast.success('Images fetched and saved!', { id: tid });
    } catch (err) {
      toast.error('Failed to fetch some images', { id: tid });
    }
  };

  const NAV_ITEMS = [
    { key: 'overview', label: 'Overview', icon: LayoutDashboard },
    { key: 'orders', label: 'Orders', icon: Package },
    { key: 'products', label: 'Products', icon: ShoppingBag },
    { key: 'price-update', label: 'Price Update', icon: IndianRupee },
    { key: 'categories', label: 'Categories', icon: Folder },
    { key: 'distributors', label: 'Distributors', icon: Users },
    { key: 'users', label: 'Users', icon: UserCog },
    { key: 'analytics', label: 'Analytics', icon: AreaChartIcon },
    { key: 'reports', label: 'Reports', icon: Activity },
    { key: 'marketing', label: 'Marketing', icon: Zap },
    { key: 'feedback', label: 'Feedback', icon: MessageSquare },
    { key: 'settings', label: 'Settings', icon: Settings },
  ];

  const NORMAL_ADMIN_TABS = new Set(['overview', 'orders', 'products', 'categories', 'distributors', 'marketing', 'feedback', 'analytics', 'reports']);

  const visibleNav = NAV_ITEMS.filter(({ key: t }) => {
    if (isSuperAdmin()) return true;
    return NORMAL_ADMIN_TABS.has(t);
  });

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-black transition-colors duration-300">
      <Navbar cartCount={0} />

      {/* Left Sidebar */}
      <aside className="fixed left-0 top-20 h-[calc(100vh-80px)] w-56 bg-white dark:bg-neutral-950 border-r border-neutral-100 dark:border-neutral-800 z-30 hidden md:flex flex-col">
        <div className="px-3 py-5 border-b border-neutral-100 dark:border-neutral-800">
          <p className="text-[9px] font-black text-neutral-400 uppercase tracking-[0.3em]">Priority Bags</p>
          <p className="text-xs font-black text-neutral-900 dark:text-white mt-0.5">Admin Portal</p>
        </div>
        <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-0.5">
          {visibleNav.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => (key === 'reports' ? navigate('/admin/reports') : setActiveTab(key))}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all group ${activeTab === key
                  ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                  : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-900 hover:text-neutral-900 dark:hover:text-white'
                }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-black uppercase tracking-wide">{label}</span>
            </button>
          ))}
        </nav>
      </aside>

      {/* Main Content */}
      <div className="md:ml-56 mt-20">
        <div className="px-4 sm:px-6 lg:px-8 py-8">

          {/* Mobile nav dropdown */}
          <div className="md:hidden mb-6 relative" ref={mobileNavRef}>
            <button
              onClick={() => setMobileNavOpen(v => !v)}
              className="w-full h-12 px-4 flex items-center justify-between bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm"
            >
              <div className="flex items-center gap-2.5">
                {(() => { const item = visibleNav.find(n => n.key === activeTab); if (!item) return null; const Icon = item.icon; return <Icon className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />; })()}
                <span className="text-sm font-black uppercase tracking-wide text-neutral-900 dark:text-white">{visibleNav.find(n => n.key === activeTab)?.label || 'Menu'}</span>
              </div>
              <ChevronDown className={`w-4 h-4 text-neutral-400 transition-transform duration-200 ${mobileNavOpen ? 'rotate-180' : ''}`} />
            </button>
            {mobileNavOpen && (
              <div className="absolute top-14 left-0 right-0 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl z-50 overflow-hidden">
                {visibleNav.map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    onClick={() => { if (key === 'reports') { navigate('/admin/reports'); } else { setActiveTab(key); } setMobileNavOpen(false); }}
                    className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${activeTab === key
                      ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                      : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800'}`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-sm font-bold">{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-end gap-4 mb-10">
            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-4 w-full md:w-auto">
              <div className={`grid ${(activeTab === 'overview' || activeTab === 'categories') ? 'grid-cols-1' : 'grid-cols-2'} gap-3 w-full md:w-auto`}>

                {activeTab !== 'overview' && activeTab !== 'categories' && activeTab !== 'orders' && (
                  <Button onClick={handleDownloadReport} variant="outline" className="h-11 md:h-12 px-4 md:px-6 rounded-xl md:rounded-2xl border-2 border-neutral-200 dark:border-neutral-800 font-bold text-neutral-700 dark:text-neutral-300 hover:bg-white dark:hover:bg-neutral-900 hover:border-neutral-900 dark:hover:border-neutral-700 shadow-sm transition-all text-xs md:text-sm overflow-hidden">
                    <Download className="w-4 h-4 mr-2 hidden xs:inline" /> Export Excel
                  </Button>
                )}
                {(activeTab === 'products' || activeTab === 'distributors' || activeTab === 'users') && (
                  <Button onClick={handleDownloadTemplate} variant="outline" className="h-11 md:h-12 px-4 md:px-6 rounded-xl md:rounded-2xl border-2 border-dashed border-neutral-300 dark:border-neutral-700 font-bold text-neutral-500 dark:text-neutral-400 hover:bg-white dark:hover:bg-neutral-900 hover:border-neutral-900 dark:hover:border-neutral-700 shadow-sm transition-all text-xs md:text-sm overflow-hidden group">
                    <Download className="w-4 h-4 mr-2 hidden xs:inline group-hover:animate-bounce" /> Template
                  </Button>
                )}
              </div>

              {(activeTab === 'products' || activeTab === 'distributors') && (
                <div className="grid grid-cols-2 md:flex md:flex-row gap-3">
                  {activeTab === 'products' && (
                    <>
                      <label className="flex items-center justify-center gap-2 px-4 h-11 md:h-12 bg-white dark:bg-neutral-900 border-2 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 font-bold rounded-xl md:rounded-2xl cursor-pointer hover:border-neutral-900 dark:hover:border-neutral-700 hover:text-neutral-900 dark:hover:text-white transition-all text-xs md:text-sm shadow-sm">
                        <Zap className="w-4 h-4 text-emerald-500 hidden xs:inline" /> Stock <input type="file" className="hidden" onChange={handleStockUpdate} accept=".xlsx, .xls" />
                      </label>
                      <label className="flex items-center justify-center gap-2 px-4 h-11 md:h-12 bg-white dark:bg-neutral-900 border-2 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 font-bold rounded-xl md:rounded-2xl cursor-pointer hover:border-neutral-900 dark:hover:border-neutral-700 hover:text-neutral-900 dark:hover:text-white transition-all text-xs md:text-sm shadow-sm">
                        <Upload className="w-4 h-4 text-purple-500 hidden xs:inline" /> Bulk Img <input type="file" className="hidden" onChange={handleBulkImageUpload} accept=".zip" />
                      </label>
                    </>
                  )}
                  <label className="flex items-center justify-center gap-2 px-4 h-11 md:h-12 bg-white dark:bg-neutral-900 border-2 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 font-bold rounded-xl md:rounded-2xl cursor-pointer hover:border-neutral-900 dark:hover:border-neutral-700 hover:text-neutral-900 dark:hover:text-white transition-all text-xs md:text-sm shadow-sm">
                    <Upload className="w-4 h-4 hidden xs:inline" /> Import <input type="file" className="hidden" onChange={handleImportExcel} accept=".xlsx, .xls" />
                  </label>
                </div>
              )}
            </div>
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-32 space-y-4">
              <div className="w-12 h-12 border-4 border-neutral-200 border-t-neutral-900 rounded-full animate-spin"></div>
              <p className="text-neutral-400 font-bold animate-pulse">Synchronizing Data...</p>
            </div>
          ) : (
            <div className="space-y-10">
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* Premium Hero */}
                  <div className="relative overflow-hidden rounded-[40px] p-8 md:p-14 text-white" style={{ background: 'linear-gradient(135deg, #0f0f0f 0%, #1a1a2e 50%, #16213e 100%)' }}>
                    {/* Decorative glows */}
                    <div className="absolute top-0 right-0 w-[500px] h-[500px] rounded-full -mr-64 -mt-64 pointer-events-none" style={{ background: 'radial-gradient(circle, rgba(239,68,68,0.15) 0%, transparent 70%)' }} />
                    <div className="absolute bottom-0 left-1/3 w-64 h-64 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle, rgba(99,102,241,0.12) 0%, transparent 70%)' }} />
                    <div className="absolute top-1/2 left-0 w-48 h-48 -ml-24 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle, rgba(16,185,129,0.08) 0%, transparent 70%)' }} />

                    <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
                      <div>
                        <div className="inline-flex items-center gap-2 bg-white/10 border border-white/10 rounded-full px-4 py-1.5 mb-6">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          <span className="text-[10px] font-black uppercase tracking-[0.25em] text-white/70">Priority Bags · Admin Portal</span>
                        </div>
                        <h2 className="text-4xl md:text-6xl font-black mb-3 tracking-tight leading-none">
                          {getUser()?.name}
                        </h2>
                        <p className="text-white/40 font-medium text-sm">
                          {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                        </p>
                      </div>

                      <div className="flex flex-col gap-3 shrink-0">
                        <button onClick={() => setActiveTab('orders')} className="group flex items-center justify-between gap-8 bg-white text-neutral-900 px-6 py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-neutral-100 transition-all shadow-2xl">
                          <span>View Orders</span>
                          <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                        </button>
                        <div className="flex gap-2">
                          {[{ label: 'Add Partner', tab: 'distributors' }, { label: 'Add Product', tab: 'products' }].map(({ label, tab }) => (
                            <button key={tab} onClick={() => setActiveTab(tab)} className="flex-1 px-4 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest bg-white/8 text-white hover:bg-white/15 border border-white/10 transition-all">{label}</button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Bottom stat strip inside hero */}
                    <div className="relative z-10 mt-10 pt-8 border-t border-white/10 grid grid-cols-2 md:grid-cols-4 gap-6">
                      {[
                        { label: 'Revenue', val: `₹${Math.round(stats.total_revenue || 0).toLocaleString()}`, accent: 'text-emerald-400' },
                        { label: 'Partners', val: stats.total_distributors || 0, accent: 'text-blue-400' },
                        { label: 'processing', val: stats.processing_orders || 0, accent: 'text-orange-400' },
                        { label: 'Products', val: stats.total_products || 0, accent: 'text-purple-400' },
                      ].map((s, i) => (
                        <div key={i}>
                          <div className={`text-2xl md:text-3xl font-black ${s.accent} tracking-tight`}>{s.val}</div>
                          <div className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40 mt-1">{s.label}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Quick Access + Recent Orders row */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                    {/* Quick Access — 2 cols */}
                    <div className="lg:col-span-2">
                      <p className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.3em] mb-4">Quick Access</p>
                      <div className="grid grid-cols-2 gap-4">
                        {[
                          { label: 'Orders', icon: Package, tab: 'orders', desc: 'View & manage all orders', grad: 'from-orange-500 to-red-500' },
                          { label: 'Products', icon: ShoppingBag, tab: 'products', desc: 'Manage catalog & stock', grad: 'from-purple-500 to-pink-600' },
                          { label: 'Distributors', icon: Users, tab: 'distributors', desc: 'Partner network', grad: 'from-blue-500 to-indigo-600' },
                          { label: 'Marketing', icon: Zap, tab: 'marketing', desc: 'Banners & promotions', grad: 'from-yellow-500 to-orange-500' },
                        ].map(({ label, icon: Icon, tab, desc, grad }) => (
                          <button key={tab} onClick={() => setActiveTab(tab)}
                            className="bg-white dark:bg-neutral-900 border border-neutral-100 dark:border-neutral-800 rounded-[24px] p-5 text-left hover:shadow-xl hover:-translate-y-1 transition-all duration-300 group">
                            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${grad} flex items-center justify-center mb-4 shadow-md group-hover:scale-110 group-hover:rotate-3 transition-transform duration-300`}>
                              <Icon className="w-5 h-5 text-white" />
                            </div>
                            <div className="font-black text-neutral-900 dark:text-neutral-100 text-sm uppercase tracking-tight mb-1">{label}</div>
                            <div className="text-[11px] text-neutral-400 font-medium">{desc}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Recent Orders mini panel */}
                    <div>
                      <p className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.3em] mb-4">Recent Orders</p>
                      <div className="bg-white dark:bg-neutral-900 border border-neutral-100 dark:border-neutral-800 rounded-[24px] overflow-hidden shadow-sm">
                        {orders.slice(0, 4).length === 0 ? (
                          <div className="py-10 flex flex-col items-center justify-center gap-2">
                            <Package className="w-8 h-8 text-neutral-200 dark:text-neutral-700" />
                            <p className="text-[11px] text-neutral-400 font-bold uppercase tracking-widest">No orders yet</p>
                          </div>
                        ) : (
                          orders.slice(0, 4).map((o, i) => (
                            <div key={i} onClick={() => setActiveTab('orders')}
                              className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-50 dark:border-neutral-800 last:border-0 hover:bg-neutral-50 dark:hover:bg-neutral-800/50 cursor-pointer transition-colors group">
                              <div>
                                <span className="text-xs font-black text-neutral-900 dark:text-neutral-100 group-hover:text-blue-600 transition-colors">#{o.order_number}</span>
                                <p className="text-[10px] text-neutral-400 font-medium truncate max-w-[110px]">{o.user_name}</p>
                              </div>
                              <div className="text-right">
                                <div className="text-xs font-black text-neutral-900 dark:text-neutral-100">₹{Math.round(o.total_amount).toLocaleString()}</div>
                                <div className={`text-[9px] font-black uppercase tracking-widest ${o.status === 'processing' ? 'text-orange-500' : o.status === 'confirmed' ? 'text-blue-500' : o.status === 'shipped' ? 'text-indigo-500' : 'text-emerald-500'}`}>{o.status}</div>
                              </div>
                            </div>
                          ))
                        )}
                        <button onClick={() => setActiveTab('orders')} className="w-full py-3 text-[10px] font-black uppercase tracking-widest text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors border-t border-neutral-100 dark:border-neutral-800">
                          View All Orders →
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {(activeTab === 'distributors' || activeTab === 'users') && (
                <div className="bg-white dark:bg-black rounded-[40px] border border-neutral-100 dark:border-neutral-800 shadow-xl overflow-hidden">
                  <div className="p-10 border-b border-neutral-50 dark:border-neutral-800 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                    <div>
                      <h2 className="text-3xl font-black text-neutral-900 dark:text-neutral-100 mb-1">
                        {activeTab === 'distributors' ? 'Distributor Network' : 'Staff Users'}
                      </h2>
                      <p className="text-neutral-500 font-medium">
                        {activeTab === 'distributors' ? 'Control and monitor your distributor network' : 'Manage warehouse, sales, and management accounts'}
                      </p>
                      {activeTab === 'users' && (
                        <div className="flex gap-2 mt-4">
                          {[
                            { key: 'warehouse', label: 'Warehouse' },
                            { key: 'sales', label: 'Sales' },
                            { key: 'management', label: 'Management' },
                          ].map(({ key, label }) => (
                            <button
                              key={key}
                              onClick={() => setUsersSubTab(key)}
                              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${usersSubTab === key
                                  ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                                }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col md:flex-row gap-3 w-full md:w-auto items-center">
                      {/* Search Bar */}
                      <div className="flex items-center gap-2 bg-neutral-50 dark:bg-neutral-900 p-2 h-14 rounded-2xl border-2 border-neutral-100 dark:border-neutral-800 px-4 w-full md:w-64 focus-within:border-neutral-950 transition-all">
                        <Search className="w-4 h-4 text-neutral-400" />
                        <input
                          type="text"
                          placeholder="Search users..."
                          value={userSearch}
                          onChange={(e) => setUserSearch(e.target.value)}
                          className="bg-transparent border-none text-sm font-bold focus:outline-none w-full dark:text-neutral-100"
                        />
                      </div>

                      <div className="flex gap-2 w-full md:w-auto">
                        <Button onClick={() => triggerConfirm(
                          `Reset ${activeTab === 'distributors' ? 'Network' : 'List'}?`,
                          `This will delete ALL ${activeTab} accounts. Proceed with caution.`,
                          async () => {
                            api.delete(`/admin/users/reset?role=${activeTab === 'distributors' ? 'distributor' : usersSubTab}`).then(() => { toast.success('List Reset'); loadData(); });
                          }
                        )} variant="ghost" className="h-14 px-8 text-red-500 font-bold hover:bg-red-50 rounded-2xl">
                          Reset All
                        </Button>
                        <Button onClick={() => {
                          setEditingDistributor(null);
                          setDistributorForm({ name: '', email: '', password: '', address: '', city: '', state: '', pincode: '', phone: '', zone: '', gst_number: '', role: activeTab === 'distributors' ? 'distributor' : usersSubTab });
                          setDistDialogOpen(true);
                        }} className="h-14 px-8 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 font-bold rounded-2xl shadow-xl shadow-neutral-200 dark:shadow-neutral-900 hover:bg-neutral-800 dark:hover:bg-white transition-all flex items-center gap-3 active:scale-95 whitespace-nowrap">
                          <Plus className="w-5 h-5" /> Register New
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* User List Rendering */}
                  {(() => {
                    const currentUsers = activeTab === 'distributors' ? distributors : (usersSubTab === 'warehouse' ? warehouseUsers : usersSubTab === 'sales' ? salesPersons : managementUsers);
                    const filteredUsers = currentUsers.filter(u =>
                      u.name?.toLowerCase().includes(userSearch.toLowerCase()) ||
                      u.email?.toLowerCase().includes(userSearch.toLowerCase()) ||
                      u.phone?.toLowerCase().includes(userSearch.toLowerCase())
                    );

                    const isDist = activeTab === 'distributors';
                    const allShownSelected = filteredUsers.length > 0 && filteredUsers.every(u => selectedDistIds.includes(u.id));
                    const toggleAllShown = () => setSelectedDistIds(prev => allShownSelected
                      ? prev.filter(id => !filteredUsers.some(u => u.id === id))
                      : [...new Set([...prev, ...filteredUsers.map(u => u.id)])]);

                    return (
                      <>
                        {isDist && (
                          <div className="flex flex-col md:flex-row md:items-center gap-3 px-6 md:px-10 py-4 bg-neutral-50 dark:bg-neutral-900/50 border-b border-neutral-100 dark:border-neutral-800">
                            <label className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-neutral-500 cursor-pointer">
                              <input type="checkbox" checked={allShownSelected} onChange={toggleAllShown} className="w-4 h-4 accent-neutral-900" />
                              Select all shown
                            </label>
                            <span className="text-xs font-bold text-neutral-400">{selectedDistIds.length} selected</span>
                            <div className="flex gap-2 md:ml-auto w-full md:w-auto">
                              <select
                                value={bulkSalespersonId}
                                onChange={e => setBulkSalespersonId(e.target.value)}
                                className="h-11 flex-1 md:w-56 rounded-xl border-2 border-neutral-100 dark:border-neutral-800 bg-white dark:bg-neutral-900 dark:text-neutral-100 px-3 text-sm font-bold"
                              >
                                <option value="">Assign salesperson...</option>
                                {salesPersons.map(sp => <option key={sp.id} value={sp.id}>{sp.name}</option>)}
                                <option value="none">— Remove salesperson —</option>
                              </select>
                              <Button
                                onClick={handleBulkAssignSalesperson}
                                disabled={selectedDistIds.length === 0 || !bulkSalespersonId}
                                className="h-11 px-5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-black uppercase tracking-widest"
                              >
                                Assign {selectedDistIds.length > 0 ? selectedDistIds.length : ''}
                              </Button>
                            </div>
                          </div>
                        )}
                        <div className="md:hidden space-y-4 px-6 pb-6 pt-6">
                          {filteredUsers.length === 0 ? (
                            <div className="text-center py-8 text-neutral-400 font-bold uppercase tracking-widest text-xs">No users found</div>
                          ) : (
                            filteredUsers.map((d, i) => (
                              <div key={i} className="bg-neutral-50 dark:bg-neutral-900 rounded-3xl p-6 border border-neutral-100 dark:border-neutral-800 space-y-4 shadow-sm">
                                <div className="flex justify-between items-start">
                                  <div>
                                    {isDist && (
                                      <input type="checkbox" checked={selectedDistIds.includes(d.id)} onChange={() => toggleDistSelected(d.id)} className="w-5 h-5 mb-2 accent-neutral-900" />
                                    )}
                                    <div className="font-black text-neutral-900 dark:text-neutral-100 text-lg">{d?.name}</div>
                                    <div className="text-sm text-neutral-500 font-medium break-all">{d?.email}</div>
                                    <div className="flex flex-wrap gap-2 mt-2">
                                      {d?.phone && <span className="text-[10px] bg-neutral-100 dark:bg-neutral-800 px-2 py-1 rounded-md text-neutral-500 font-bold uppercase">{d.phone}</span>}
                                      {d?.role === 'distributor' && d?.city && <span className="text-[10px] bg-blue-50 dark:bg-blue-900/20 text-blue-600 px-2 py-1 rounded-md font-bold uppercase">{d.city}</span>}
                                      {d?.role === 'distributor' && d?.salesperson_name && <span className="text-[10px] bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 px-2 py-1 rounded-md font-bold uppercase">SP: {d.salesperson_name}</span>}
                                      {d?.role === 'sales' && d?.zone && <span className="text-[10px] bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 px-2 py-1 rounded-md font-bold uppercase">City: {d.zone}</span>}
                                    </div>
                                  </div>
                                  <div className="flex gap-2">
                                    <Button onClick={() => handleEditDistributor(d)} variant="ghost" size="icon" className="h-11 w-11 text-neutral-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl">
                                      <Pencil className="w-4 h-4" />
                                    </Button>
                                    <Button onClick={() => handleDeleteDistributor(d.id)} variant="ghost" size="icon" className="h-11 w-11 text-neutral-400 hover:text-red-600 hover:bg-red-50 rounded-xl">
                                      <Trash2 className="w-4 h-4" />
                                    </Button>
                                  </div>
                                </div>

                                <div className="flex items-center gap-3 py-3 border-t border-dashed border-neutral-200 dark:border-neutral-700">
                                  <code className="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 px-3 py-1.5 rounded-lg font-mono text-xs font-bold w-full text-center">
                                    {'••••••••'}
                                  </code>
                                </div>

                                <div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-widest text-neutral-400">
                                  <span>Joined {d?.created_at ? new Date(d.created_at).toLocaleDateString() : 'N/A'}</span>
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left">
                            <thead>
                              <tr className="bg-neutral-50 dark:bg-neutral-900/50 text-[11px] font-black text-neutral-400 uppercase tracking-[0.2em] border-b border-neutral-100 dark:border-neutral-800">
                                {isDist && <th className="pl-10 py-6 w-4"></th>}
                                <th className="px-10 py-6">Partner Identity</th>
                                <th className="px-10 py-6">Access Credentials</th>
                                <th className="px-10 py-6">Onboarding Date</th>
                                <th className="px-10 py-6 text-right">Settings</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-neutral-50 dark:divide-neutral-800">
                              {filteredUsers.map((d, i) => (
                                <tr key={i} className="group hover:bg-neutral-50/50 dark:hover:bg-neutral-900/30 transition-colors">
                                  {isDist && (
                                    <td className="pl-10 py-8 w-4">
                                      <input type="checkbox" checked={selectedDistIds.includes(d.id)} onChange={() => toggleDistSelected(d.id)} className="w-5 h-5 accent-neutral-900" />
                                    </td>
                                  )}
                                  <td className="px-10 py-8">
                                    <div className="font-black text-neutral-900 dark:text-neutral-100 text-lg mb-0.5">{d?.name}</div>
                                    <div className="text-sm text-neutral-500 font-medium">{d?.email}</div>
                                    <div className="flex flex-wrap gap-2 mt-2">
                                      {d?.phone && <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest">{d.phone}</span>}
                                      {d?.role === 'distributor' && d?.city && <span className="text-[10px] text-blue-600 font-black uppercase tracking-widest flex items-center gap-1 bg-blue-50 dark:bg-blue-900/20 px-2 py-0.5 rounded-lg border border-blue-100 dark:border-blue-900/30">{d.city}</span>}
                                      {d?.role === 'distributor' && d?.salesperson_name && <span className="text-[10px] text-emerald-600 font-black uppercase tracking-widest flex items-center gap-1 bg-emerald-50 dark:bg-emerald-900/20 px-2 py-0.5 rounded-lg border border-emerald-100 dark:border-emerald-900/30">SP: {d.salesperson_name}</span>}
                                      {d?.role === 'sales' && d?.zone && <span className="text-[10px] text-emerald-600 font-black uppercase tracking-widest flex items-center gap-1 bg-emerald-50 dark:bg-emerald-900/20 px-2 py-0.5 rounded-lg border border-emerald-100 dark:border-emerald-900/30">City: {d.zone}</span>}
                                    </div>
                                  </td>
                                  <td className="px-10 py-8">
                                    <code className="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 px-4 py-2 rounded-xl font-mono text-sm font-bold ring-1 ring-blue-100 dark:ring-blue-900/30">
                                      {'••••••••'}
                                    </code>
                                  </td>
                                  <td className="px-10 py-8 text-neutral-400 font-bold text-sm uppercase tracking-wider">
                                    {d?.created_at ? new Date(d.created_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : 'N/A'}
                                  </td>
                                  <td className="px-10 py-8 text-right">
                                    <div className="flex justify-end gap-2">
                                      <Button onClick={() => handleEditDistributor(d)} variant="ghost" className="text-neutral-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all">
                                        <Pencil className="w-4 h-4" />
                                      </Button>
                                      <Button onClick={() => handleDeleteDistributor(d.id)} variant="ghost" className="text-neutral-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all">
                                        <Trash2 className="w-5 h-5" />
                                      </Button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {filteredUsers.length === 0 && (
                            <div className="text-center py-20 text-neutral-400 font-black uppercase tracking-[0.2em] text-sm">
                              No matching users found
                            </div>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {activeTab === 'products' && (
                <div className="space-y-8">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6 mb-8">
                    <div className="flex-1">
                      <h2 className="text-3xl font-black text-neutral-900 dark:text-neutral-100 mb-1">Catalogue Control</h2>
                      <p className="text-neutral-500 font-medium">
                        {productSearch || subCategoryFilter !== 'all'
                          ? `Found ${filteredProducts.length} products`
                          : `Managing ${products.length} active product SKUs`
                        }
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row flex-wrap items-center gap-3 w-full lg:w-auto">
                      {/* Search Bar */}
                      <div className="flex items-center gap-2 bg-white dark:bg-black p-2 h-11 md:h-12 rounded-xl md:rounded-2xl border-2 border-neutral-100 dark:border-neutral-800 px-4 shadow-sm w-full sm:w-48 md:w-64 focus-within:border-neutral-950 transition-all">
                        <Search className="w-4 h-4 text-neutral-400" />
                        <input
                          type="text"
                          placeholder="Search model..."
                          value={productSearch}
                          onChange={(e) => setProductSearch(e.target.value)}
                          className="bg-transparent border-none text-xs md:text-sm font-bold focus:outline-none w-full dark:text-neutral-100"
                        />
                      </div>

                      {/* Sub-Category Filter */}
                      <div className="flex items-center gap-2 bg-white dark:bg-black p-2 h-11 md:h-12 rounded-xl md:rounded-2xl border-2 border-neutral-100 dark:border-neutral-800 px-4 shadow-sm w-full sm:w-48 md:w-56 focus-within:border-neutral-950 transition-all text-xs">
                        <Filter className="w-4 h-4 text-neutral-400" />
                        <select
                          value={subCategoryFilter}
                          onChange={(e) => setSubCategoryFilter(e.target.value)}
                          className="bg-transparent border-none text-xs md:text-sm font-bold focus:outline-none w-full dark:text-neutral-100 cursor-pointer"
                        >
                          <option value="all">Sub-Category</option>
                          {[...new Set(products.map(p => p.sub_category).filter(Boolean))].sort().map(sub => (
                            <option key={sub} value={sub}>{sub}</option>
                          ))}
                        </select>
                      </div>

                      <div className="flex gap-2 w-full sm:w-auto">
                        {selectedProducts.length > 0 && (
                          <Button
                            onClick={handleBulkProductDelete}
                            className="h-11 md:h-12 px-4 md:px-6 bg-red-600 text-white font-bold rounded-xl shadow-lg hover:bg-red-700 transition-all flex gap-3 items-center animate-in fade-in slide-in-from-right-4"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>Delete {selectedProducts.length}</span>
                          </Button>
                        )}

                        <Button
                          onClick={handleSelectAllProducts}
                          variant="outline"
                          className={`h-11 md:h-12 border-2 rounded-xl px-4 text-xs font-bold transition-all ${selectedProducts.length === filteredProducts.length && filteredProducts.length > 0
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'border-neutral-200 text-neutral-600 hover:border-neutral-900'
                            }`}
                        >
                          {selectedProducts.length === filteredProducts.length && filteredProducts.length > 0 ? 'Deselect All' : 'Select All'}
                        </Button>

                        <Button onClick={() => triggerConfirm(
                          'Delete All Products?',
                          'This will permanently delete ALL products in your database. This action cannot be undone.',
                          async () => {
                            try {
                              await api.delete('/products/reset');
                              toast.success('All products deleted successfully');
                              loadData();
                            } catch (err) {
                              toast.error(err.response?.data?.detail || 'Failed to delete products');
                            }
                          }
                        )} variant="outline" className="h-11 md:h-12 border-none text-red-500 font-bold hover:bg-red-50 rounded-xl px-3 md:px-4 text-[10px] md:text-xs">
                          Reset
                        </Button>
                        <Button onClick={() => setDialogOpen(true)} className="h-11 md:h-12 px-4 md:px-6 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 font-bold rounded-xl shadow-lg hover:bg-neutral-800 dark:hover:bg-white transition-all flex gap-2 flex-1 md:flex-none text-xs">
                          <Plus className="w-4 h-4" /> New
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
                    {filteredProducts.map((p, i) => (
                      <div key={i} className="group bg-white dark:bg-black rounded-[32px] border border-neutral-100 dark:border-neutral-800 overflow-hidden shadow-sm hover:shadow-2xl transition-all duration-500">
                        <div className="relative aspect-square overflow-hidden bg-white flex items-center justify-center p-4">
                          <div className="absolute top-4 left-4 z-20">
                            <input
                              type="checkbox"
                              checked={selectedProducts.includes(p.id)}
                              onChange={() => toggleProductSelection(p.id)}
                              className="w-6 h-6 rounded-lg accent-red-600 cursor-pointer border-2 border-neutral-200 shadow-sm"
                            />
                          </div>
                          <img
                            src={getImgUrl(p.images?.[0], 400)}

                            className="w-full h-full object-contain mix-blend-multiply transition-transform duration-700 group-hover:scale-110"
                            alt={p.name}
                            onError={(e) => { e.target.src = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjQwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZjFmNWY5Ii8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIxNiIgZmlsbD0iIzk0YTNiOCIgdGV4dC1hbmNob3I9Im1pZGRsZSI+SW1hZ2UgTWlzc2luZzwvdGV4dD48L3N2Zz4='; }}
                          />
                          <div className="absolute top-4 right-4 flex gap-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 transform translate-y-0 md:translate-y-2 md:group-hover:translate-y-0 transition-all duration-300 z-10">
                            <button onClick={() => { setEditingProduct(p); handleEditProduct(p); }} className="w-9 h-9 md:w-10 md:h-10 bg-white/95 backdrop-blur rounded-xl shadow-xl flex items-center justify-center text-neutral-900 hover:bg-blue-600 hover:text-white transition-all transform hover:scale-110 border border-neutral-100" title="Edit Product">
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button onClick={() => handleDeleteProduct(p.id)} className="w-9 h-9 md:w-10 md:h-10 bg-red-600 rounded-xl shadow-xl flex items-center justify-center text-white hover:bg-red-700 transition-all border border-red-500">
                              <Trash2 className="w-4 h-4 md:w-5 md:h-5" />
                            </button>
                          </div>
                          {p.stock <= 10 && (
                            <div className={`absolute bottom-4 left-4 px-3 py-1 text-white text-[10px] font-black uppercase tracking-tighter rounded-full shadow-lg ${p.stock <= 0 ? 'bg-neutral-900' : 'bg-red-600'}`}>
                              {p.stock <= 0 ? 'OUT OF STOCK' : `Low Stock: ${p.stock}`}
                            </div>
                          )}
                        </div>
                        <div className="p-6">
                          <div className="flex justify-between items-start mb-2">
                            <div className="text-xs text-neutral-400 font-black uppercase tracking-widest truncate">{p.category} • {p.sub_category}</div>
                            {p.discount_percentage > 0 && Number(p.discount_percentage).toFixed(2) !== '67.75' && (
                              <span className="bg-blue-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full animate-bounce">
                                {Number(p.discount_percentage).toFixed(2).replace(/\.00$/, '')}% OFF
                              </span>
                            )}
                          </div>
                          <h4 className="font-extrabold text-[#0F172A] dark:text-neutral-100 text-xl mb-3 truncate">{p.name}</h4>

                          {/* Color Options */}
                          <div className="flex gap-1.5 mb-4">
                            {p.colors?.map((c, idx) => (
                              <div key={idx} className="w-4 h-4 rounded-full border border-neutral-200 dark:border-neutral-800 shadow-sm" style={{ background: getColorBackground(c.name, c.hex) }} title={c.name} />
                            ))}
                            {(!p.colors || p.colors.length === 0) && <span className="text-[10px] text-neutral-300 italic">No colors</span>}
                          </div>

                          <div className="flex items-end justify-between pt-4 border-t border-neutral-50 dark:border-neutral-800">
                            <div>
                              {p.mrp > p.price && (
                                <div className="text-[11px] text-neutral-400 font-bold line-through ml-1">₹{p.mrp.toLocaleString()}</div>
                              )}
                              <div className="text-2xl font-black text-neutral-900 dark:text-neutral-100 leading-none">₹{Math.round(p.price).toLocaleString()}</div>
                            </div>
                            <div className="text-right">
                              <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-tighter">Inventory</div>
                              <div className={`text-sm font-black ${p.stock <= 10 ? 'text-red-500' : 'text-neutral-900 dark:text-neutral-100'}`}>{p.stock} Units</div>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'orders' && (
                <div className="bg-white dark:bg-black rounded-[40px] border border-neutral-100 dark:border-neutral-800 shadow-xl overflow-hidden">
                  <div className="p-10 border-b border-neutral-50 dark:border-neutral-800 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                    <div>
                      <h2 className="text-3xl font-black text-neutral-900 dark:text-neutral-100 mb-1">Order History</h2>
                      <p className="text-neutral-500 font-medium">Tracking {orders.length} transaction entries</p>
                    </div>

                    <div className="flex flex-col xl:flex-row items-center gap-4 w-full md:w-auto">
                      {/* Professional Search */}
                      <div className="flex items-center gap-3 bg-neutral-100/50 dark:bg-neutral-900/50 p-1 rounded-2xl border border-neutral-200/50 dark:border-neutral-700/50 w-full md:w-64 focus-within:ring-4 focus-within:ring-blue-500/10 transition-all">
                        <div className="w-10 h-10 flex items-center justify-center bg-white dark:bg-neutral-800 rounded-xl shadow-sm">
                          <Search className="w-4 h-4 text-blue-600" />
                        </div>
                        <input
                          type="text"
                          placeholder="Search Orders..."
                          value={orderSearch}
                          onChange={(e) => setOrderSearch(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && loadData()}
                          className="bg-transparent border-none text-xs font-black placeholder:text-neutral-400 focus:outline-none py-1 w-full dark:text-neutral-100 uppercase tracking-tight"
                        />
                      </div>

                      {/* Pro Date Range Picker — hidden on mobile, mobile section below handles it */}
                      <div className="hidden md:flex items-center gap-2 bg-neutral-100/50 dark:bg-neutral-900/50 p-1.5 rounded-[24px] border border-neutral-200/50 dark:border-neutral-700/50 w-full md:w-auto">
                        <div className="flex items-center gap-3 px-4 h-10 bg-white dark:bg-neutral-800 rounded-xl shadow-sm border border-neutral-100 dark:border-neutral-700">
                          <div className="flex items-center gap-2">
                            <Calendar className="w-4 h-4 text-blue-600" />
                            <span className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.2em]">From</span>
                          </div>
                          <input
                            type="date"
                            value={dateFilter.start}
                            onChange={(e) => setDateFilter({ ...dateFilter, start: e.target.value })}
                            className="bg-transparent border-none text-[11px] font-black focus:outline-none cursor-pointer dark:text-neutral-100 dark:[color-scheme:dark] w-28 uppercase"
                          />
                        </div>

                        <div className="w-4 h-px bg-neutral-300 dark:bg-neutral-700" />

                        <div className="flex items-center gap-3 px-4 h-10 bg-white dark:bg-neutral-800 rounded-xl shadow-sm border border-neutral-100 dark:border-neutral-700">
                          <div className="flex items-center gap-2">
                            <Calendar className="w-4 h-4 text-blue-600" />
                            <span className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.2em]">To</span>
                          </div>
                          <input
                            type="date"
                            value={dateFilter.end}
                            onChange={(e) => setDateFilter({ ...dateFilter, end: e.target.value })}
                            className="bg-transparent border-none text-[11px] font-black focus:outline-none cursor-pointer dark:text-neutral-100 dark:[color-scheme:dark] w-28 uppercase"
                          />
                        </div>

                        {(dateFilter.start || dateFilter.end) && (
                          <button
                            onClick={() => setDateFilter({ start: '', end: '' })}
                            className="h-10 px-4 flex items-center justify-center text-[10px] font-black text-red-600 hover:bg-red-50 rounded-xl transition-all uppercase tracking-widest border border-transparent hover:border-red-100"
                          >
                            <X className="w-3.5 h-3.5 mr-2" /> Reset
                          </button>
                        )}
                      </div>

                      <div className="flex gap-3 w-full md:w-auto">
                        <Button
                          onClick={handleDownloadOrdersExcel}
                          className="flex-1 md:flex-none h-12 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl px-6 font-black text-neutral-900 dark:text-white hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-all flex items-center justify-center gap-2 shadow-sm"
                        >
                          <Download className="w-4 h-4 text-blue-600" />
                          <span className="text-[10px] uppercase tracking-[0.15em]">Export Report</span>
                        </Button>

                        <Button
                          onClick={() => triggerConfirm(
                            'Clear Order Logs?',
                            'This will delete the entire order history permanently.',
                            async () => {
                              api.delete('/orders/reset').then(() => { toast.success('Orders Wiped'); loadData(); });
                            }
                          )}
                          variant="ghost"
                          className="h-12 text-red-500 hover:text-red-600 font-black hover:bg-red-50 dark:hover:bg-red-950/30 rounded-2xl px-6 transition-all border border-transparent hover:border-red-100 flex items-center justify-center gap-2"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span className="text-[10px] uppercase tracking-[0.15em]">Wipe Logs</span>
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Status Filter Chips */}
                  <div className="flex gap-2 overflow-x-auto px-6 md:px-10 pt-6 pb-2 no-scrollbar">
                    {[
                      { id: 'all', label: 'All Orders' },
                      { id: 'processing', label: 'Processing' },
                      { id: 'confirmed', label: 'Confirmed' },
                      { id: 'shipped', label: 'Shipped' },
                      { id: 'cancelled', label: 'Cancelled' },
                    ].map(tab => (
                      <button
                        key={tab.id}
                        onClick={() => setOrderStatusFilter(tab.id)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all whitespace-nowrap border ${
                          orderStatusFilter === tab.id
                            ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-black dark:border-white shadow-sm'
                            : 'bg-white text-neutral-500 border-neutral-200 hover:border-neutral-400 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-400'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${
                          orderStatusFilter === tab.id
                            ? 'bg-white/20 text-white dark:bg-black/20 dark:text-black'
                            : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300'
                        }`}>
                          {tab.id === 'all' ? orders.length : orders.filter(o => o.status === tab.id).length}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Mobile date filter */}
                  <div className="md:hidden px-6 pb-4">
                    <div className="flex flex-col gap-2 bg-neutral-50 dark:bg-neutral-900/50 p-4 rounded-2xl border border-neutral-100 dark:border-neutral-800">
                      <span className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.2em]">Date Range</span>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 flex items-center gap-2 bg-white dark:bg-neutral-800 rounded-xl px-3 h-10 border border-neutral-100 dark:border-neutral-700">
                          <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
                          <input
                            type="date"
                            value={dateFilter.start}
                            onChange={(e) => setDateFilter({ ...dateFilter, start: e.target.value })}
                            className="bg-transparent border-none text-[11px] font-black focus:outline-none cursor-pointer dark:text-neutral-100 dark:[color-scheme:dark] w-full"
                          />
                        </div>
                        <div className="flex-1 flex items-center gap-2 bg-white dark:bg-neutral-800 rounded-xl px-3 h-10 border border-neutral-100 dark:border-neutral-700">
                          <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
                          <input
                            type="date"
                            value={dateFilter.end}
                            onChange={(e) => setDateFilter({ ...dateFilter, end: e.target.value })}
                            className="bg-transparent border-none text-[11px] font-black focus:outline-none cursor-pointer dark:text-neutral-100 dark:[color-scheme:dark] w-full"
                          />
                        </div>
                        {(dateFilter.start || dateFilter.end) && (
                          <button
                            onClick={() => setDateFilter({ start: '', end: '' })}
                            className="h-10 w-10 flex items-center justify-center text-red-500 hover:bg-red-50 rounded-xl border border-transparent hover:border-red-100"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="md:hidden space-y-4 px-6 pb-6">
                    {orders
                      .filter(o => {
                        // Status Filter
                        if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;

                        // Text Search Filter
                        if (orderSearch) {
                          const q = orderSearch.toLowerCase();
                          const matchId = o.order_number?.toString().toLowerCase().includes(q);
                          const matchName = o.user_name?.toLowerCase().includes(q);
                          const matchStatus = o.status?.toLowerCase().includes(q);
                          const matchLr = o.lr_no?.toLowerCase().includes(q);
                          const matchItems = o.items?.some(item => {
                            const prod = products.find(p => p.id === item.product_id);
                            return prod?.name?.toLowerCase().includes(q) || prod?.design_group?.toLowerCase().includes(q);
                          });
                          if (!matchId && !matchName && !matchStatus && !matchLr && !matchItems) return false;
                        }

                        // Date Range Filter
                        if (!dateFilter.start && !dateFilter.end) return true;
                        const d = new Date(o.created_at);
                        if (dateFilter.start && d < new Date(dateFilter.start)) return false;
                        if (dateFilter.end) {
                          const end = new Date(dateFilter.end);
                          end.setHours(23, 59, 59, 999);
                          if (d > end) return false;
                        }
                        return true;
                      })
                      .map((o, i) => (
                        <div key={i} className="bg-neutral-50 dark:bg-neutral-900/50 rounded-3xl p-6 border border-neutral-100 dark:border-neutral-800 space-y-4 shadow-sm group">
                          <div className="flex justify-between items-start">
                            <div>
                              <span className="font-mono text-lg font-black text-neutral-900 dark:text-neutral-100 tracking-tighter">#{o.order_number}</span>
                              <div className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest mt-1">
                                {new Date(o.created_at).toLocaleDateString()} • {o.items?.length || 0} Items
                              </div>
                            </div>
                            <div className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shadow-sm ring-1 ring-inset ${o.status === 'processing' ? 'bg-amber-50 text-amber-600 ring-amber-100' :
                              o.status === 'confirmed' ? 'bg-blue-50 text-blue-600 ring-blue-100' :
                                o.status === 'shipped' ? 'bg-emerald-50 text-emerald-600 ring-emerald-100' :
                                  'bg-rose-50 text-rose-600 ring-rose-100 dark:bg-rose-950/40 dark:text-rose-400'
                              }`}>
                              {o.status}
                            </div>
                          </div>

                          <div className="py-3 border-t border-dashed border-neutral-200 dark:border-neutral-700">
                            <div className="font-bold text-neutral-700 dark:text-neutral-100 text-sm mb-1">{o.user_name}</div>
                            <div className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest">ID: {o.user_id?.slice(-6)}</div>

                            {/* Mini Item Preview (First 2) */}
                            <div className="mt-3 space-y-1">
                              {(() => {
                                const aggregatedItems = {};
                                o.items?.forEach(item => {
                                  if (!aggregatedItems[item.product_id]) aggregatedItems[item.product_id] = { ...item, quantity: 0 };
                                  aggregatedItems[item.product_id].quantity += item.quantity;
                                });
                                return Object.values(aggregatedItems).slice(0, 2).map((item, idx) => {
                                  const prod = products.find(p => p.id === item.product_id);
                                  return (
                                    <div key={idx} className="flex justify-between items-center text-xs text-neutral-500">
                                      <div className="flex items-center gap-2">
                                        <span className="truncate max-w-[150px]">{prod ? prod.name : 'Unknown'}</span>
                                        <span className="font-bold text-neutral-900 dark:text-neutral-100">x{item.quantity}</span>
                                      </div>
                                      <button
                                        onClick={() => setEditingQty({
                                          orderId: o.id,
                                          productId: item.product_id,
                                          color: item.color,
                                          quantity: item.quantity
                                        })}
                                        className="p-3 text-blue-500 hover:bg-blue-50 rounded-lg"
                                      >
                                        <Pencil className="w-3 h-3" />
                                      </button>
                                    </div>
                                  );
                                });
                              })()}
                              {(new Set(o.items?.map(i => i.product_id)).size > 2) && <div className="text-[10px] text-neutral-400 italic">+ more items...</div>}
                            </div>
                          </div>


                          <div className="flex items-end justify-between border-t border-neutral-100 dark:border-neutral-800 pt-4">
                            <div>
                              <div className="text-[10px] uppercase font-bold text-neutral-400">Total</div>
                              <div className="text-xl font-black text-neutral-900 dark:text-neutral-100">₹{Math.round(o.total_amount).toLocaleString()}</div>
                            </div>
                            <div className="flex gap-2">
                              <button onClick={() => handlePrintSummary(o)} className="p-3 bg-white dark:bg-neutral-800 rounded-lg shadow-sm text-neutral-400 hover:text-neutral-900 border border-neutral-100 dark:border-neutral-600" title="Print Summary">
                                <Printer className="w-4 h-4" />
                              </button>
                              <select
                                value={o.status}
                                onChange={(e) => handleUpdateOrderStatus(o.id, e.target.value)}
                                className="bg-white dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-600 text-xs font-black uppercase tracking-widest text-neutral-500 dark:text-neutral-300 rounded-xl px-3 py-2 cursor-pointer outline-none"
                              >
                                <option value="processing">Processing</option>
                                <option value="confirmed">Confirm</option>
                                <option value="shipped">Ship</option>

                                <option value="cancelled">Cancel</option>
                              </select>
                            </div>
                          </div>
                          <button
                            onClick={() => { setEditingPriceOrder(o); setNewPrice(o.total_amount); }}
                            className="w-full py-3 text-xs font-black text-blue-500 bg-blue-50 dark:bg-blue-900/20 rounded-xl uppercase tracking-widest hover:bg-blue-100 transition-colors"
                          >
                            Adjust Price
                          </button>
                        </div>
                      ))}
                  </div>

                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="bg-neutral-50/50 dark:bg-neutral-900/50 text-[10px] font-black text-neutral-400 uppercase tracking-[0.2em] border-b border-neutral-100 dark:border-neutral-800">
                          <th className="px-5 py-5">Order Entry</th>
                          <th className="px-5 py-5">Party Name</th>
                          <th className="px-5 py-5">Article Name</th>
                          <th className="px-5 py-5">QTY</th>
                          <th className="px-5 py-5">Total Amount</th>
                          <th className="px-5 py-5 text-right">Process Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-50 dark:divide-neutral-800">
                        {orders
                          .filter(o => {
                            // Status Filter
                            if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;

                            // Text Search Filter
                            if (orderSearch) {
                              const q = orderSearch.toLowerCase();
                              const matchId = o.order_number?.toString().toLowerCase().includes(q);
                              const matchName = o.user_name?.toLowerCase().includes(q);
                              const matchStatus = o.status?.toLowerCase().includes(q);
                              const matchLr = o.lr_no?.toLowerCase().includes(q);
                              const matchItems = o.items?.some(item => {
                                const prod = products.find(p => p.id === item.product_id);
                                return prod?.name?.toLowerCase().includes(q) || prod?.design_group?.toLowerCase().includes(q);
                              });
                              if (!matchId && !matchName && !matchStatus && !matchLr && !matchItems) return false;
                            }

                            if (!dateFilter.start && !dateFilter.end) return true;
                            const d = new Date(o.created_at);
                            if (dateFilter.start && d < new Date(dateFilter.start)) return false;
                            if (dateFilter.end) {
                              const end = new Date(dateFilter.end);
                              end.setHours(23, 59, 59, 999);
                              if (d > end) return false;
                            }
                            return true;
                          })
                          .map((o, i) => {
                            const totalQty = o.items?.reduce((sum, item) => sum + (item.quantity || 0), 0) || 0;
                            return (
                              <tr key={i} className="hover:bg-neutral-50/30 dark:hover:bg-neutral-800/20 transition-colors group">
                                <td className="px-5 py-6">
                                  <div className="flex flex-col gap-1">
                                    <span className="font-mono text-base font-black text-neutral-900 dark:text-neutral-100 tracking-tighter group-hover:text-blue-600 transition-colors">#{o.order_number}</span>
                                    <div className="flex items-center gap-2">
                                      <div className="w-1.5 h-1.5 rounded-full bg-neutral-200 dark:bg-neutral-800" />
                                      <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest">
                                        {new Date(o.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-5 py-6">
                                  <div className="font-bold text-neutral-700 dark:text-neutral-100 text-sm">{o.user_name}</div>
                                  <div className="text-[10px] text-neutral-400 font-black uppercase tracking-tighter mt-0.5">{o.user_email}</div>
                                </td>
                                <td className="px-5 py-6">
                                  <div className="flex flex-col gap-2 min-w-[200px]">
                                    {(() => {
                                      // Aggregate by product for UI display
                                      const aggregated = {};
                                      o.items?.forEach(item => {
                                        if (!aggregated[item.product_id]) aggregated[item.product_id] = { ...item, quantity: 0 };
                                        aggregated[item.product_id].quantity += item.quantity;
                                      });
                                      return Object.values(aggregated).map((item, idx) => {
                                        const prod = products.find(p => p.id === item.product_id);
                                        return (
                                          <div key={idx} className="h-12 flex items-center bg-blue-50/30 dark:bg-blue-900/10 px-4 rounded-xl border border-blue-100/50 dark:border-blue-800/20 shadow-sm">
                                            <div className="flex items-center gap-3">
                                              <div className="w-2 h-2 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.4)]" />
                                              <span className="text-[11px] text-neutral-900 dark:text-neutral-100 font-black leading-tight uppercase tracking-tight">
                                                {prod ? prod.name : 'Unknown Article'}
                                              </span>
                                            </div>
                                          </div>
                                        );
                                      });
                                    })()}
                                    {(!o.items || o.items.length === 0) && <span className="text-neutral-300 italic text-[10px] text-center py-2 uppercase font-bold tracking-widest">No Items Identified</span>}
                                  </div>
                                </td>
                                <td className="px-5 py-6">
                                  <div className="flex flex-col gap-2">
                                    {(() => {
                                      const aggregated = {};
                                      o.items?.forEach(item => {
                                        if (!aggregated[item.product_id]) aggregated[item.product_id] = { ...item, quantity: 0 };
                                        aggregated[item.product_id].quantity += item.quantity;
                                      });
                                      return Object.values(aggregated).map((item, idx) => {
                                        const isEditing = editingQty && editingQty.orderId === o.id && editingQty.productId === item.product_id;

                                        return (
                                          <div key={idx} className="h-12 flex items-center justify-between gap-4">
                                            {isEditing ? (
                                              <div className="flex items-center gap-2 animate-in zoom-in duration-200">
                                                <input
                                                  type="number"
                                                  autoFocus
                                                  className="w-16 h-8 text-center bg-white dark:bg-neutral-800 border-2 border-blue-600 rounded-lg text-xs font-black focus:ring-4 focus:ring-blue-500/10 outline-none shadow-sm"
                                                  value={editingQty.quantity}
                                                  onChange={(e) => setEditingQty({ ...editingQty, quantity: parseInt(e.target.value) || 0 })}
                                                  onKeyDown={(e) => {
                                                    if (e.key === 'Enter') handleUpdateOrderItemQty();
                                                    if (e.key === 'Escape') setEditingQty(null);
                                                  }}
                                                />
                                                <input
                                                  type="text"
                                                  placeholder="Remark"
                                                  className="w-24 h-8 px-2 bg-white dark:bg-neutral-800 border-2 border-blue-600 rounded-lg text-[10px] focus:ring-4 focus:ring-blue-500/10 outline-none shadow-sm"
                                                  value={editingQty.remark || ''}
                                                  onChange={(e) => setEditingQty({ ...editingQty, remark: e.target.value })}
                                                  onKeyDown={(e) => {
                                                    if (e.key === 'Enter') handleUpdateOrderItemQty();
                                                    if (e.key === 'Escape') setEditingQty(null);
                                                  }}
                                                />
                                                <div className="flex gap-1">
                                                  <button onClick={handleUpdateOrderItemQty} className="h-8 px-3 bg-blue-600 text-white text-[10px] font-black rounded-lg hover:bg-blue-700 shadow-md shadow-blue-500/20 uppercase transition-all">Set</button>
                                                  <button onClick={() => setEditingQty(null)} className="h-8 px-3 bg-neutral-100 dark:bg-neutral-800 text-neutral-500 text-[10px] font-black rounded-lg hover:bg-neutral-200 transition-all uppercase">X</button>
                                                </div>
                                              </div>
                                            ) : (
                                              <div className="flex items-center gap-3 group/qty">
                                                <div className="flex flex-col">
                                                  <span className="text-[12px] font-black text-neutral-900 dark:text-neutral-100">x{item.quantity}</span>
                                                  <span className="text-[8px] text-neutral-400 font-black uppercase tracking-widest lg:hidden">Quantity</span>
                                                </div>
                                                <button
                                                  onClick={() => setEditingQty({
                                                    orderId: o.id,
                                                    productId: item.product_id,
                                                    color: item.color,
                                                    quantity: item.quantity,
                                                    remark: ''
                                                  })}
                                                  className="opacity-0 group-hover/qty:opacity-100 p-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-all"
                                                  title="Edit Quantity"
                                                >
                                                  <Pencil className="w-3.5 h-3.5" />
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        );
                                      });
                                    })()}
                                  </div>
                                  <div className="mt-4 px-1 pt-3 border-t-2 border-neutral-100 dark:border-neutral-800 flex justify-between items-center group/total">
                                    <div className="flex flex-col">
                                      <span className="text-xs font-black text-neutral-400 uppercase tracking-[0.2em] group-hover/total:text-blue-500 transition-colors">Total QTY</span>
                                      <span className="text-[15px] font-black text-neutral-900 dark:text-neutral-100 leading-none">{totalQty}</span>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-5 py-6">
                                  <div className="flex flex-col">
                                    <div className="text-lg font-black text-neutral-900 dark:text-neutral-100 tracking-tighter">₹{Math.round(o.total_amount).toLocaleString()}</div>
                                    <div className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest mt-0.5">Order Total</div>
                                  </div>
                                </td>
                                <td className="px-5 py-6 text-right">
                                  <div className="flex flex-col items-end gap-2 min-w-[180px]">
                                    <div className="flex items-center gap-2">
                                      <button
                                        onClick={() => handlePrintSummary(o)}
                                        className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors bg-neutral-50 dark:bg-neutral-900 rounded-lg"
                                        title="Print Summary"
                                      >
                                        <Printer className="w-3.5 h-3.5" />
                                      </button>
                                      <div className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-[0.1em] shadow-sm ring-1 ring-inset ${o.status === 'processing' ? 'bg-amber-50 text-amber-600 ring-amber-100' :
                                        o.status === 'confirmed' ? 'bg-blue-50 text-blue-600 ring-blue-100' :
                                          o.status === 'shipped' ? 'bg-emerald-50 text-emerald-600 ring-emerald-100' :
                                            'bg-rose-50 text-rose-600 ring-rose-100 dark:bg-rose-950/40 dark:text-rose-400'
                                        }`}>
                                        {o.status}
                                      </div>
                                    </div>
                                    <select
                                      value={o.status}
                                      onChange={(e) => handleUpdateOrderStatus(o.id, e.target.value)}
                                      className="bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[10px] font-black uppercase tracking-widest text-neutral-500 dark:text-neutral-300 rounded-xl px-3 py-1.5 hover:bg-neutral-100 focus:ring-2 focus:ring-blue-100 transition-all cursor-pointer outline-none w-full"
                                    >
                                      <option value="processing">Mark Processing</option>
                                      <option value="confirmed">Confirm Order</option>
                                      <option value="shipped">Mark Shipped</option>

                                      <option value="cancelled">Cancel Order</option>
                                    </select>
                                    <button
                                      onClick={() => { setEditingPriceOrder(o); setNewPrice(Math.round(o.total_amount)); }}
                                      className="text-[9px] font-black text-blue-500 hover:underline uppercase tracking-widest"
                                    >
                                      Adjust Price
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeTab === 'categories' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {categories.map((cat) => (
                    <div key={cat.id} className="bg-white dark:bg-black p-8 rounded-[32px] border border-neutral-100 dark:border-neutral-800 shadow-sm hover:shadow-xl transition-all group">
                      <div className="flex justify-between items-start mb-6">
                        <div className="w-14 h-14 bg-orange-100 dark:bg-orange-950/30 rounded-2xl flex items-center justify-center text-orange-600 dark:text-orange-400 group-hover:bg-orange-600 group-hover:text-white transition-colors">
                          <div className="font-black text-xl">{cat.name[0]}</div>
                        </div>
                        <span className="bg-neutral-100 dark:bg-neutral-900 px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-widest text-neutral-500 dark:text-neutral-400">{cat.slug}</span>
                      </div>

                      <h3 className="text-2xl font-black text-neutral-900 dark:text-neutral-100 mb-2">{cat.name}</h3>
                      <p className="text-neutral-500 font-medium mb-8 text-sm">{cat.sub_categories.length} Sub-categories Active</p>

                      <div className="space-y-4 mt-8">
                        <Label className="font-bold text-neutral-700 dark:text-neutral-300">Category Preview Image</Label>
                        <Input
                          defaultValue={cat.image}
                          placeholder="/cat-image.png or URL"
                          className="rounded-xl bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 h-12 dark:text-neutral-100"
                          onBlur={async (e) => {
                            if (e.target.value !== cat.image) {
                              const tid = toast.loading("Updating image...");
                              try {
                                await api.put(`/categories/${cat.id}`, { ...cat, image: e.target.value });
                                toast.success("Image updated!", { id: tid });
                                loadData();
                              } catch (err) {
                                toast.error("Failed Update", { id: tid });
                              }
                            }
                          }}
                        />
                      </div>

                      <div className="space-y-4 mt-6">
                        <Label className="font-bold text-neutral-700 dark:text-neutral-300">Sub-Category Catalogues</Label>
                        {cat.sub_categories.map((subCat) => (
                          <div key={subCat} className="space-y-2 mt-2">
                            <Label className="text-xs font-bold text-neutral-500">{subCat}</Label>
                            <div className="flex gap-2">
                              <Input
                                defaultValue={cat.sub_category_catalogs?.[subCat] || ''}
                                placeholder="https://..."
                                className="flex-1 rounded-xl bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 dark:text-neutral-100"
                                onBlur={async (e) => {
                                  const newUrl = e.target.value;
                                  const currentUrl = cat.sub_category_catalogs?.[subCat] || '';
                                  if (newUrl !== currentUrl) {
                                    const tid = toast.loading(`Updating ${subCat} catalog...`);
                                    try {
                                      const updatedCatalogs = { ...(cat.sub_category_catalogs || {}) };
                                      updatedCatalogs[subCat] = newUrl;
                                      await api.put(`/categories/${cat.id}`, { ...cat, sub_category_catalogs: updatedCatalogs });
                                      toast.success(`${subCat} catalogue updated!`, { id: tid });
                                      loadData();
                                    } catch (err) {
                                      toast.error("Failed Update", { id: tid });
                                    }
                                  }
                                }}
                              />
                              <Button size="icon" variant="outline" className="rounded-xl border-neutral-200 dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800" onClick={() => window.open(cat.sub_category_catalogs?.[subCat], '_blank')} disabled={!cat.sub_category_catalogs?.[subCat]}>
                                <Download className="w-4 h-4" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {activeTab === 'marketing' && (
                <div className="space-y-8">
                  <div className="flex justify-between items-end">
                    <div>
                      <h2 className="text-3xl font-black text-neutral-900 dark:text-neutral-100 mb-1">Marketing Assets</h2>
                      <p className="text-neutral-500 font-medium">Manage Hero Banners and Promotional Content</p>
                    </div>
                    <Button onClick={() => { setEditingBanner(null); setBannerForm({ url: '', title: '', subtitle: '', tag: '', active: true }); setBannerDialogOpen(true); }} className="h-12 px-8 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-bold rounded-xl shadow-lg hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-all flex gap-3">
                      <Plus className="w-5 h-5" /> New Banner
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
                    {banners.map((ban, i) => (
                      <div key={i} className={`group bg-white dark:bg-black rounded-[32px] border border-neutral-100 dark:border-neutral-800 overflow-hidden shadow-sm hover:shadow-xl transition-all ${!ban.active && 'opacity-60'}`}>
                        <div className="relative aspect-video bg-neutral-100 dark:bg-neutral-900">
                          <img src={ban.url} className="w-full h-full object-cover" alt="" />
                          <div className="absolute top-4 right-4 flex gap-2">
                            <button onClick={() => handleEditBanner(ban)} className="w-10 h-10 bg-white/90 backdrop-blur rounded-xl shadow-xl flex items-center justify-center text-neutral-900 hover:bg-blue-600 hover:text-white transition-all">
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button onClick={() => handleDeleteBanner(ban.id)} className="w-10 h-10 bg-red-600 rounded-xl shadow-xl flex items-center justify-center text-white hover:bg-red-700 transition-all">
                              <Trash2 className="w-5 h-5" />
                            </button>
                          </div>
                        </div>
                        <div className="p-6">
                          <span className="text-[10px] font-black text-red-500 uppercase tracking-widest block mb-2">{ban.tag}</span>
                          <h4 className="font-black text-neutral-900 dark:text-neutral-100 text-xl mb-1">{ban.title}</h4>
                          <p className="text-neutral-500 text-sm font-medium line-clamp-1">{ban.subtitle}</p>
                        </div>
                      </div>
                    ))}
                    {banners.length === 0 && (
                      <div className="col-span-full py-20 bg-neutral-50 dark:bg-black rounded-[40px] border-2 border-dashed border-neutral-200 dark:border-neutral-800 text-center">
                        <p className="text-neutral-400 font-black uppercase tracking-[0.2em]">No banners active</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'settings' && (
                <div className="flex flex-col md:flex-row gap-6 items-start">
                  {/* Sidebar */}
                  <div className="w-full md:w-56 shrink-0">
                    <div className="bg-white dark:bg-neutral-900 border border-neutral-100 dark:border-neutral-800 rounded-[28px] p-3 shadow-sm">
                      {[
                        { key: 'security', label: 'Security', icon: ShieldAlert, desc: 'Password & access' },
                        { key: 'admins', label: 'Admin Accounts', icon: Users, desc: 'Create & manage admins' },
                        { key: 'maintenance', label: 'Maintenance', icon: Settings, desc: 'Take portal offline' },
                        { key: 'danger', label: 'Danger Zone', icon: AlertTriangle, desc: 'Destructive actions', red: true },
                      ].map(({ key, label, icon: Icon, desc, red }) => (
                        <button
                          key={key}
                          onClick={() => setSettingsSection(key)}
                          className={`w-full flex items-center gap-3 p-3 rounded-2xl text-left transition-all mb-1 last:mb-0 ${settingsSection === key
                              ? red
                                ? 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400'
                                : 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                              : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                            }`}
                        >
                          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${settingsSection === key
                              ? red ? 'bg-red-100 dark:bg-red-900/30 text-red-600' : 'bg-white/15 dark:bg-black/15'
                              : 'bg-neutral-100 dark:bg-neutral-800'
                            }`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-xs font-black uppercase tracking-wide">{label}</div>
                            <div className={`text-[10px] font-medium ${settingsSection === key && !red ? 'text-white/60 dark:text-neutral-600' : 'text-neutral-400'}`}>{desc}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Content panel */}
                  <div className="flex-1 min-w-0">
                    {settingsSection === 'security' && (
                      <div className="bg-white dark:bg-black rounded-[40px] border border-neutral-100 dark:border-neutral-800 shadow-xl p-8 md:p-10">
                        <div className="flex items-center gap-4 mb-8">
                          <div className="w-12 h-12 bg-neutral-900 dark:bg-white rounded-2xl flex items-center justify-center shadow-lg">
                            <ShieldAlert className="w-6 h-6 text-white dark:text-neutral-900" />
                          </div>
                          <div>
                            <h2 className="text-2xl font-black text-neutral-900 dark:text-neutral-100">Access Security</h2>
                            <p className="text-sm text-neutral-400 font-medium">Modify your admin password</p>
                          </div>
                        </div>
                        <form onSubmit={handlePasswordChange} className="space-y-5">
                          <div className="space-y-2">
                            <Label className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">Current Password</Label>
                            <Input type="password" value={passwordForm.old} onChange={e => setPasswordForm({ ...passwordForm, old: e.target.value })} required className="h-12 rounded-2xl border-2 border-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 focus:border-neutral-900 dark:focus:border-white" placeholder="••••••••" />
                          </div>
                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-2">
                              <Label className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">New Password</Label>
                              <Input type="password" value={passwordForm.new} onChange={e => setPasswordForm({ ...passwordForm, new: e.target.value })} required className="h-12 rounded-2xl border-2 border-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 focus:border-neutral-900 dark:focus:border-white" placeholder="••••" />
                            </div>
                            <div className="space-y-2">
                              <Label className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">Confirm</Label>
                              <Input type="password" value={passwordForm.confirm} onChange={e => setPasswordForm({ ...passwordForm, confirm: e.target.value })} required className="h-12 rounded-2xl border-2 border-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 focus:border-neutral-900 dark:focus:border-white" placeholder="••••" />
                            </div>
                          </div>
                          <Button type="submit" className="w-full h-12 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-black rounded-2xl hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-all uppercase tracking-widest text-xs">
                            Update Password
                          </Button>
                        </form>
                      </div>
                    )}

                    {settingsSection === 'admins' && (
                      <div className="bg-white dark:bg-black rounded-[40px] border border-neutral-100 dark:border-neutral-800 shadow-xl p-8 md:p-10">
                        <div className="flex items-center gap-4 mb-8">
                          <div className="w-12 h-12 bg-blue-600 rounded-2xl flex items-center justify-center shadow-lg shadow-blue-200 dark:shadow-blue-900/30">
                            <Users className="w-6 h-6 text-white" />
                          </div>
                          <div>
                            <h2 className="text-2xl font-black text-neutral-900 dark:text-neutral-100">Admin Accounts</h2>
                            <p className="text-sm text-neutral-400 font-medium">Create new admin users</p>
                          </div>
                        </div>
                        <form onSubmit={handleCreateAdmin} className="space-y-5">
                          <div className="space-y-2">
                            <Label className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">Full Name</Label>
                            <Input value={newAdminForm.name} onChange={e => setNewAdminForm({ ...newAdminForm, name: e.target.value })} required className="h-12 rounded-2xl border-2 border-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 focus:border-blue-600" placeholder="Admin Name" />
                          </div>
                          <div className="space-y-2">
                            <Label className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">Email Address</Label>
                            <Input type="email" autoComplete="off" value={newAdminForm.email} onChange={e => setNewAdminForm({ ...newAdminForm, email: e.target.value })} required className="h-12 rounded-2xl border-2 border-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 focus:border-blue-600" placeholder="admin@example.com" />
                          </div>
                          <div className="space-y-2">
                            <Label className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">Password</Label>
                            <Input type="password" autoComplete="new-password" value={newAdminForm.password} onChange={e => setNewAdminForm({ ...newAdminForm, password: e.target.value })} required className="h-12 rounded-2xl border-2 border-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 focus:border-blue-600" placeholder="••••••••" />
                          </div>
                          <Button type="submit" className="w-full h-12 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 transition-all uppercase tracking-widest text-xs shadow-lg shadow-blue-200 dark:shadow-blue-900/30">
                            Create Admin User
                          </Button>
                        </form>

                        <div className="mt-10">
                          <h3 className="text-sm font-black uppercase tracking-widest text-neutral-900 dark:text-neutral-100 mb-4">Existing Admins</h3>
                          {adminUsers.length === 0 ? (
                            <p className="text-sm text-neutral-400">No admin accounts found.</p>
                          ) : (
                            <div className="space-y-2">
                              {adminUsers.map(u => (
                                <div key={u.id} className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-neutral-100 dark:border-neutral-800">
                                  <div className="min-w-0">
                                    <p className="font-bold text-neutral-900 dark:text-neutral-100 truncate">{u.name}</p>
                                    <p className="text-xs text-neutral-400 truncate">{u.email}</p>
                                  </div>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => handleMakeDistributor(u)}
                                    className="h-9 px-4 rounded-xl text-[10px] font-black uppercase tracking-widest shrink-0"
                                  >
                                    Make Distributor
                                  </Button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {settingsSection === 'maintenance' && (
                      <div className="bg-white dark:bg-black rounded-[40px] border border-neutral-100 dark:border-neutral-800 shadow-xl p-8 md:p-10">
                        <div className="flex items-center gap-4 mb-8">
                          <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${maintenance.enabled ? 'bg-red-600' : 'bg-emerald-600'}`}>
                            <Settings className="w-6 h-6 text-white" />
                          </div>
                          <div>
                            <h2 className="text-2xl font-black text-neutral-900 dark:text-neutral-100">Maintenance Mode</h2>
                            <p className={`text-sm font-bold ${maintenance.enabled ? 'text-red-600' : 'text-emerald-600'}`}>
                              {maintenance.enabled ? 'ON — portal is down for all users' : 'OFF — portal is live'}
                            </p>
                          </div>
                        </div>
                        <p className="text-sm text-neutral-500 mb-6">
                          While maintenance mode is on, distributors, sales, warehouse, management and admin users see a maintenance page and cannot log in or use the portal. Only Super Admin can still use it.
                        </p>
                        <div className="space-y-2 mb-6">
                          <Label className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">Message shown to users</Label>
                          <Textarea
                            value={maintenance.message}
                            onChange={e => setMaintenance({ ...maintenance, message: e.target.value })}
                            maxLength={500}
                            className="min-h-[90px] rounded-2xl border-2 border-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
                          />
                        </div>
                        {maintenance.enabled ? (
                          <div className="flex flex-col sm:flex-row gap-3">
                            <Button onClick={() => saveMaintenance(false)} className="flex-1 h-12 bg-emerald-600 text-white font-black rounded-2xl hover:bg-emerald-700 uppercase tracking-widest text-xs">
                              Bring Portal Back Online
                            </Button>
                            <Button onClick={() => saveMaintenance(true)} variant="outline" className="h-12 rounded-2xl font-black uppercase tracking-widest text-xs">
                              Update Message
                            </Button>
                          </div>
                        ) : (
                          <Button
                            onClick={() => triggerConfirm(
                              'Take portal down?',
                              'All users except Super Admin will be blocked until you turn maintenance mode off.',
                              () => saveMaintenance(true)
                            )}
                            className="w-full h-12 bg-red-600 text-white font-black rounded-2xl hover:bg-red-700 uppercase tracking-widest text-xs"
                          >
                            Turn On Maintenance Mode
                          </Button>
                        )}
                      </div>
                    )}

                    {settingsSection === 'danger' && (
                      <div className="bg-red-50/50 dark:bg-red-900/10 rounded-[40px] p-8 md:p-10 border border-red-100 dark:border-red-900/30">
                        <div className="flex items-center gap-4 mb-8">
                          <div className="w-12 h-12 bg-red-600 rounded-2xl flex items-center justify-center shadow-lg shadow-red-200 dark:shadow-red-900/30">
                            <AlertTriangle className="w-6 h-6 text-white" />
                          </div>
                          <div>
                            <h2 className="text-2xl font-black text-red-600 dark:text-red-400">Danger Zone</h2>
                            <p className="text-sm text-red-500/70 dark:text-red-400/70 font-medium">Irreversible destructive actions</p>
                          </div>
                        </div>
                        <div className="bg-white dark:bg-black/30 rounded-3xl p-6 border border-red-100 dark:border-red-900/20 mb-4">
                          <h3 className="text-sm font-black text-neutral-900 dark:text-neutral-100 mb-1">Factory System Reset</h3>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 font-medium mb-5">Permanently deletes ALL products, orders, and all user accounts. The database will be wiped clean. This cannot be undone.</p>
                          <Button onClick={() => triggerConfirm(
                            'Factory System Wipe?',
                            'CRITICAL: This will delete ALL products, orders, and distributors. The database will be completely empty.',
                            async () => {
                              toast.loading('Performing system wipe...');
                              await api.delete('/products/reset');
                              await api.delete('/orders/reset');
                              await api.delete('/admin/users/reset?role=distributor');
                              await api.delete('/admin/users/reset?role=warehouse');
                              await api.delete('/admin/users/reset?role=sales');
                              toast.success('System clear');
                            }
                          )} variant="destructive" className="h-12 w-full rounded-2xl font-black uppercase tracking-widest text-xs shadow-xl shadow-red-100 dark:shadow-none">
                            Factory System Reset
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'feedback' && (
                <div className="space-y-6">
                  <h2 className="text-3xl font-black text-neutral-900 dark:text-neutral-100 mb-6">Distributor Voice</h2>

                  <div className="grid gap-4">
                    {feedbacks.length === 0 ? (
                      <div className="p-12 text-center bg-neutral-50 dark:bg-black rounded-[32px] border border-neutral-100 dark:border-neutral-800">
                        <MessageSquare className="w-12 h-12 text-neutral-300 mx-auto mb-4" />
                        <h3 className="text-lg font-black text-neutral-900 dark:text-neutral-100">No Feedback Yet</h3>
                        <p className="text-neutral-500">Voice feedback from distributors will appear here.</p>
                      </div>
                    ) : (
                      feedbacks.map((item) => (
                        <div key={item.id} className={`p-6 rounded-3xl border transition-all ${item.is_read ? 'bg-white dark:bg-black border-neutral-100 dark:border-neutral-800' : 'bg-blue-50 dark:bg-blue-900/10 border-blue-100 dark:border-blue-900/30 shadow-sm'}`}>
                          <div className="flex justify-between items-start mb-4">
                            <div>
                              <h4 className="font-black text-neutral-900 dark:text-neutral-100 text-lg">{item.product_name || 'Unknown Product'}</h4>
                              <div className="flex items-center gap-2 text-xs font-bold text-neutral-500 mt-1">
                                <span className="bg-neutral-100 dark:bg-neutral-900 px-2 py-1 rounded-md text-neutral-600 dark:text-neutral-400">By: {item.user_name}</span>
                                <span>•</span>
                                <span>{new Date(item.created_at).toLocaleDateString()}</span>
                              </div>
                            </div>
                            {!item.is_read && (
                              <span className="bg-blue-500 text-white text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-widest animate-pulse">New Input</span>
                            )}
                          </div>

                          <div className="bg-white/50 dark:bg-neutral-900/50 p-4 rounded-2xl border border-black/5 dark:border-white/5">
                            <p className="text-neutral-700 dark:text-neutral-300 font-medium leading-relaxed italic">"{item.feedback_text}"</p>
                          </div>

                          {Array.isArray(item.replies) && item.replies.length > 0 && (
                            <div className="mt-4 space-y-2">
                              {item.replies.map((r, idx) => (
                                <div key={idx} className={`p-3 rounded-2xl border ${r.role === 'distributor' ? 'mr-6 bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800' : 'ml-6 bg-emerald-50 dark:bg-emerald-900/10 border-emerald-100 dark:border-emerald-900/30'}`}>
                                  <p className="text-sm text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap">{r.text}</p>
                                  <p className="text-[10px] font-bold text-neutral-500 mt-1">{r.role === 'distributor' ? 'Distributor' : 'Admin'} · {r.by} • {new Date(r.created_at).toLocaleString()}</p>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="mt-4 space-y-2">
                            <Textarea
                              value={feedbackReplies[item.id] || ''}
                              onChange={(e) => setFeedbackReplies(prev => ({ ...prev, [item.id]: e.target.value }))}
                              placeholder="Write a reply to the distributor (sent by email)..."
                              className="min-h-[70px] rounded-2xl text-sm"
                            />
                            <div className="flex justify-end gap-2">
                              {!item.is_read && (
                                <Button
                                  onClick={async () => {
                                    await api.put(`/admin/feedbacks/${item.id}/read`);
                                    setFeedbacks(prev => prev.map(f => f.id === item.id ? { ...f, is_read: true } : f));
                                    toast.success('Marked as read');
                                  }}
                                  variant="outline"
                                  className="h-9 px-4 rounded-xl text-[10px] font-black uppercase tracking-widest"
                                >
                                  Mark as Read
                                </Button>
                              )}
                              <Button
                                disabled={sendingReplyId === item.id || !(feedbackReplies[item.id] || '').trim()}
                                onClick={async () => {
                                  const text = (feedbackReplies[item.id] || '').trim();
                                  if (!text) return;
                                  setSendingReplyId(item.id);
                                  try {
                                    const res = await api.post(`/admin/feedbacks/${item.id}/reply`, { reply_text: text });
                                    setFeedbacks(prev => prev.map(f => f.id === item.id
                                      ? { ...f, is_read: true, replies: [...(f.replies || []), res.data.reply] }
                                      : f));
                                    setFeedbackReplies(prev => ({ ...prev, [item.id]: '' }));
                                    toast.success(res.data.emailed ? 'Reply sent to distributor' : 'Reply saved (no distributor email on file)');
                                  } catch (err) {
                                    toast.error(err.response?.data?.detail || 'Failed to send reply');
                                  } finally {
                                    setSendingReplyId(null);
                                  }
                                }}
                                className="h-9 px-4 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-[10px] font-black uppercase tracking-widest hover:bg-neutral-800 dark:hover:bg-neutral-200"
                              >
                                {sendingReplyId === item.id ? 'Sending...' : 'Send Reply'}
                              </Button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'price-update' && (
                <div className="max-w-4xl mx-auto space-y-8">
                  <div className="bg-white dark:bg-black rounded-[40px] border border-neutral-100 dark:border-neutral-800 shadow-xl p-10 overflow-hidden relative">
                    <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/5 blur-[100px] rounded-full -mr-32 -mt-32"></div>

                    <div className="relative z-10 flex flex-col md:flex-row items-center gap-10">
                      <div className="w-24 h-24 bg-emerald-50 dark:bg-emerald-950/30 rounded-3xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-lg shadow-emerald-500/10">
                        <IndianRupee className="w-12 h-12" />
                      </div>

                      <div className="flex-1 text-center md:text-left">
                        <h2 className="text-4xl font-black text-neutral-900 dark:text-neutral-100 mb-2">Bulk Price Update</h2>
                        <p className="text-neutral-500 font-medium leading-relaxed max-w-xl">
                          Update product prices across the entire catalog by uploading an Excel file. Use the 'Design Group' and 'MRP' columns to automatically calculate distributor prices.
                        </p>
                      </div>
                    </div>

                    <div className="mt-12 grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="bg-neutral-50 dark:bg-neutral-900/50 p-8 rounded-[32px] border border-neutral-100 dark:border-neutral-800">
                        <h4 className="text-sm font-black text-neutral-900 dark:text-neutral-100 uppercase tracking-widest mb-6 flex items-center gap-2">
                          <Filter className="w-4 h-4 text-emerald-500" />
                          Required Columns
                        </h4>
                        <ul className="space-y-4">
                          {[
                            { label: 'Design Group', desc: 'Used to identify the product collection' },
                            { label: 'MRP', desc: 'Base price before discount' },
                            { label: 'Category', desc: 'Optional: refine by category' },
                            { label: 'Sub-Category', desc: 'Optional: refine by sub-category' }
                          ].map((col, i) => (
                            <li key={i} className="flex items-start gap-3">
                              <div className="w-5 h-5 rounded-full bg-white dark:bg-neutral-800 flex items-center justify-center border border-neutral-200 dark:border-neutral-700 mt-0.5">
                                <ChevronRight className="w-3 h-3 text-emerald-500" />
                              </div>
                              <div>
                                <div className="text-sm font-black text-neutral-800 dark:text-neutral-200 tracking-tight">{col.label}</div>
                                <div className="text-xs text-neutral-500 dark:text-neutral-400">{col.desc}</div>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="flex flex-col gap-4">
                        <div className="bg-white dark:bg-neutral-900 p-8 rounded-[32px] border border-neutral-100 dark:border-neutral-800 shadow-sm flex flex-col items-center justify-center text-center group transition-all hover:border-emerald-500/50" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); handlePriceUpdate({ target: { files: e.dataTransfer.files } }); }}>
                          <div className="w-16 h-16 bg-neutral-50 dark:bg-neutral-800 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                            <Upload className="w-8 h-8 text-neutral-400 group-hover:text-emerald-500 transition-colors" />
                          </div>
                          <h4 className="text-lg font-black text-neutral-900 dark:text-neutral-100 mb-2">Upload Master File</h4>
                          <p className="text-xs text-neutral-400 font-medium mb-8">Drop your .xlsx or .xls file here to start the update process.</p>

                          <label className="w-full">
                            <Button asChild className="w-full h-14 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-black rounded-2xl shadow-xl hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-all cursor-pointer">
                              <span>Select Master Excel <input type="file" className="hidden" onChange={handlePriceUpdate} accept=".xlsx, .xls" /></span>
                            </Button>
                          </label>
                        </div>

                        <div className="flex items-center gap-3 p-4 bg-orange-50 dark:bg-orange-950/20 rounded-2xl border border-orange-100 dark:border-orange-900/30">
                          <AlertTriangle className="w-5 h-5 text-orange-500 shrink-0" />
                          <p className="text-[10px] text-orange-700 dark:text-orange-400 font-bold leading-tight">
                            This will update 67.75% distributor price based on MRP. Ensure your data is accurate before uploading.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'analytics' && (
                advancedAnalytics ? (
                  <div className="space-y-12">
                    <div className="bg-neutral-900 border border-neutral-800 rounded-[40px] p-8 md:p-12 text-white shadow-2xl relative overflow-hidden">
                      <div className="absolute top-0 right-0 w-64 h-64 bg-red-600/10 blur-[100px] rounded-full -mr-32 -mt-32"></div>
                      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
                        <div>
                          <div className="flex items-center gap-3 mb-4">
                            <div className="w-10 h-10 bg-red-600 rounded-2xl flex items-center justify-center">
                              <TrendingUp className="w-5 h-5 text-white" />
                            </div>
                            <span className="text-[10px] font-black uppercase tracking-[0.3em] text-red-500">Executive Report</span>
                          </div>
                          <h2 className="text-4xl md:text-5xl font-black tracking-tight mb-2">Performance Analytics</h2>
                          <p className="text-neutral-400 font-medium max-w-md">Comprehensive business intelligence and stock alerts.</p>
                        </div>
                        <div className="bg-neutral-800/50 backdrop-blur-md p-6 rounded-3xl border border-neutral-700/50 flex flex-wrap items-center gap-4">
                          <div className="space-y-1">
                            <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest ml-1">Date Range</label>
                            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2">
                              <Input type="date" value={analyticsDateFilter.start} onChange={(e) => setAnalyticsDateFilter(prev => ({ ...prev, start: e.target.value }))} className="bg-neutral-900 border-neutral-700 text-white h-10 w-full sm:w-36 rounded-xl text-xs font-bold" />
                              <span className="text-neutral-600 text-sm font-bold hidden sm:block">to</span>
                              <Input type="date" value={analyticsDateFilter.end} onChange={(e) => setAnalyticsDateFilter(prev => ({ ...prev, end: e.target.value }))} className="bg-neutral-900 border-neutral-700 text-white h-10 w-full sm:w-36 rounded-xl text-xs font-bold" />
                              <Button onClick={() => loadData()} className="h-10 bg-red-600 hover:bg-red-700 text-white font-black rounded-xl px-6 transform active:scale-95 transition-all text-xs w-full sm:w-auto">Apply</Button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="bg-white dark:bg-neutral-900 p-8 rounded-[32px] border border-neutral-100 dark:border-neutral-800 shadow-sm hover:shadow-2xl transition-all">
                        <div className="flex justify-between items-start mb-6">
                          <div className="w-14 h-14 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 rounded-2xl flex items-center justify-center"><TrendingUp className="w-7 h-7" /></div>
                          <div className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-tighter ${advancedAnalytics.growth_rate >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600'}`}>{advancedAnalytics.growth_rate >= 0 ? '+' : ''}{advancedAnalytics.growth_rate}% Growth</div>
                        </div>
                        <div className="text-4xl font-black text-neutral-900 dark:text-neutral-100 mb-1">₹{advancedAnalytics.sales_velocity.reduce((acc, curr) => acc + curr.sales, 0).toLocaleString()}</div>
                        <div className="text-sm text-neutral-400 font-bold uppercase tracking-widest">Total Revenue</div>
                      </div>
                      <div className="bg-white dark:bg-neutral-900 p-8 rounded-[32px] border border-neutral-100 dark:border-neutral-800 shadow-sm hover:shadow-2xl transition-all">
                        <div className="w-14 h-14 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 rounded-2xl flex items-center justify-center mb-6"><Activity className="w-7 h-7" /></div>
                        <div className="text-4xl font-black text-neutral-900 dark:text-neutral-100 mb-1">{advancedAnalytics.sales_velocity.reduce((acc, curr) => acc + (curr.count || 0), 0)}</div>
                        <div className="text-sm text-neutral-400 font-bold uppercase tracking-widest">Total Orders</div>
                      </div>
                      <div className="bg-white dark:bg-neutral-900 p-8 rounded-[32px] border border-neutral-100 dark:border-neutral-800 shadow-sm hover:shadow-2xl transition-all">
                        <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mb-6"><Users className="w-7 h-7" /></div>
                        <div className="text-4xl font-black text-neutral-900 dark:text-neutral-100 mb-1">{advancedAnalytics.distributor_health.filter(d => d.score > 70).length}</div>
                        <div className="text-sm text-neutral-400 font-bold uppercase tracking-widest">Elite Distributors</div>
                      </div>
                    </div>

                    <div className="bg-white dark:bg-black p-8 md:p-12 rounded-[50px] border border-neutral-100 dark:border-neutral-800 shadow-xl">
                      <h3 className="text-2xl font-black text-neutral-900 dark:text-neutral-100 mb-12">Daily Sales Trend</h3>
                      <div className="h-[400px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={advancedAnalytics.sales_velocity}>
                            <defs><linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#EF4444" stopOpacity={0.3} /><stop offset="95%" stopColor="#EF4444" stopOpacity={0} /></linearGradient></defs>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" opacity={0.3} />
                            <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 700, fill: '#94A3B8' }} dy={10} tickFormatter={(str) => new Date(str).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} />
                            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 700, fill: '#94A3B8' }} tickFormatter={(val) => `₹${val >= 1000 ? (val / 1000) + 'k' : val}`} />
                            <Tooltip contentStyle={{ backgroundColor: '#000', color: '#fff', borderRadius: '24px', border: 'none', padding: '16px' }} itemStyle={{ color: '#fff', fontWeight: 900, textTransform: 'uppercase', fontSize: '10px' }} labelStyle={{ color: '#64748B', fontWeight: 900, marginBottom: '8px' }} />
                            <Area type="monotone" dataKey="sales" stroke="#EF4444" strokeWidth={4} fillOpacity={1} fill="url(#colorSales)" />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="h-96 flex flex-col items-center justify-center bg-neutral-50 dark:bg-neutral-900 rounded-[50px] border border-dashed border-neutral-200 dark:border-neutral-800">
                    <div className="w-12 h-12 border-4 border-neutral-200 border-t-red-600 rounded-full animate-spin mb-4"></div>
                    <p className="text-neutral-400 font-bold">Analyzing Portal Intelligence...</p>
                  </div>
                )
              )}
            </div>
          )}

          {/* Dialogs */}
          <Dialog open={dialogOpen} onOpenChange={(v) => { setDialogOpen(v); if (!v) setEditingProduct(null); }}>
            <DialogContent className="w-[95vw] max-w-4xl rounded-[40px] p-6 md:p-10 max-h-[90vh] overflow-y-auto border-none shadow-2xl bg-white dark:bg-black">
              <DialogHeader className="mb-8">
                <DialogTitle className="text-4xl font-black text-neutral-900 dark:text-neutral-100 flex items-center gap-3">
                  {editingProduct ? <Package className="text-blue-500" /> : <Plus className="text-blue-500" />}
                  {editingProduct ? 'Update Product' : 'New Product Listing'}
                </DialogTitle>
              </DialogHeader>

              <form onSubmit={handleProductSubmit} className="space-y-10">
                {/* Essential Info */}
                <div className="bg-neutral-50 dark:bg-neutral-900/50 p-8 rounded-[32px] space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest ml-1">PRODUCT NAME</Label>
                      <Input value={productForm.name} onChange={e => setProductForm({ ...productForm, name: e.target.value })} required className="h-14 rounded-2xl bg-white dark:bg-neutral-900 border-none shadow-sm text-lg font-bold dark:text-neutral-100" placeholder="Infinity Backpack..." />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest ml-1">MRP (₹)</Label>
                        <Input type="number" value={productForm.mrp} onChange={e => setProductForm({ ...productForm, mrp: e.target.value })} required className="h-14 rounded-2xl bg-white dark:bg-neutral-900 border-none shadow-sm text-lg font-bold text-neutral-500 dark:text-neutral-400" placeholder="0.00" />
                      </div>
                      {productForm.discount_percentage !== 67.75 && (
                        <div className="space-y-2">
                          <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest ml-1 flex justify-between">BASE OFF (%)</Label>
                          <Input disabled type="number" step="0.01" value={productForm.discount_percentage} className="h-14 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border-none shadow-inner text-lg font-bold text-neutral-400 dark:text-neutral-600 opacity-70 cursor-not-allowed" />
                        </div>
                      )}
                      <div className="space-y-2">
                        <Label className="text-xs font-black text-red-500 uppercase tracking-widest ml-1 flex justify-between">SPECIAL EXTRA % {productForm.special_discount > 0 && <span className="bg-red-500 text-white px-2 py-0.5 rounded text-[10px]">APPLIED</span>}</Label>
                        <Input type="number" step="1" value={productForm.special_discount} onChange={e => setProductForm({ ...productForm, special_discount: e.target.value })} className="h-14 rounded-2xl bg-white dark:bg-neutral-900 border-2 border-red-100 dark:border-red-900/30 shadow-sm text-lg font-bold text-red-600 dark:text-red-400 focus:border-red-500" />
                      </div>
                    </div>

                  </div>

                  <div className="flex items-center justify-between p-4 bg-blue-50 dark:bg-blue-900/20 rounded-2xl border border-blue-100 dark:border-blue-900/30">
                    <span className="text-sm font-black text-blue-900 dark:text-blue-100 uppercase">Effective Distributor Price:</span>
                    <span className="text-2xl font-black text-blue-600 dark:text-blue-400">₹ {productForm.price}</span>
                  </div>
                </div>

                {/* Visuals & Colors */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-4">
                    <div className="flex justify-between items-center px-1">
                      <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest">PRODUCT MEDIA</Label>
                      <div className="flex items-center gap-2">
                        <label className="text-[10px] font-black text-blue-600 dark:text-blue-400 cursor-pointer bg-blue-50 dark:bg-blue-900/20 px-3 py-1.5 rounded-full hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors border border-blue-100 dark:border-blue-900/30">
                          <Upload className="w-3 h-3 inline mr-1" /> BATCH UPLOAD <input type="file" multiple className="hidden" onChange={handleImageUpload} />
                        </label>
                        <label className="text-[10px] font-black text-purple-600 dark:text-purple-400 cursor-pointer bg-purple-50 dark:bg-purple-900/20 px-3 py-1.5 rounded-full hover:bg-purple-100 dark:hover:bg-purple-900/40 transition-colors border border-purple-100 dark:border-purple-900/30">
                          <Folder className="w-3 h-3 inline mr-1" /> UPLOAD FOLDER <input type="file" webkitdirectory="true" directory="true" multiple className="hidden" onChange={(e) => handleImageUpload(e, true)} />
                        </label>
                      </div>
                    </div>

                    <div className="relative group/field">
                      <Textarea
                        placeholder="Paste direct image URLs (comma separated)..."
                        value={productForm.images}
                        onChange={e => {
                          const val = e.target.value;
                          if (val.includes('sharepoint.com') || val.includes('onedrive.aspx')) {
                            toast.error("SharePoint FOLDER links cannot be scraped directly. Please use UPLOAD FOLDER above instead.", { duration: 6000 });
                          }
                          setProductForm({ ...productForm, images: val });
                        }}
                        className="rounded-2xl bg-neutral-50 dark:bg-neutral-900 border-none shadow-inner min-h-[80px] text-sm pr-20 dark:text-neutral-100 mb-4"
                      />
                      {productForm.images && !productForm.images.includes('sharepoint') && (
                        <Button
                          type="button"
                          onClick={handleFetchFromUrl}
                          className="absolute right-3 bottom-16 h-8 text-[10px] font-black bg-blue-600 hover:bg-blue-700 text-white rounded-full shadow-lg"
                        >
                          FETCH PERMANENTLY
                        </Button>
                      )}

                      {/* Image Thumbnails Gallery with Delete Option */}
                      {productForm.images && (
                        <div className="grid grid-cols-4 sm:grid-cols-5 gap-3">
                          {productForm.images.split(',').map(s => s.trim()).filter(s => s).map((img, i) => (
                            <div key={i} className="relative aspect-square rounded-xl overflow-hidden group/img bg-white border border-neutral-100 dark:border-neutral-800">
                              <img src={getImgUrl(img, 200)} alt="" className="w-full h-full object-contain" />
                              <button
                                type="button"
                                onClick={() => handleDeleteProductImage(img)}
                                className="absolute top-1 right-1 p-1.5 bg-red-500 text-white rounded-lg opacity-0 group-hover/img:opacity-100 transition-opacity shadow-lg"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="bg-neutral-50/50 dark:bg-neutral-900/50 p-4 rounded-2xl border border-neutral-100 dark:border-neutral-800 space-y-2">
                      <h4 className="text-[10px] font-black text-neutral-500 dark:text-neutral-400 uppercase tracking-widest">SharePoint/OneDrive Instruction</h4>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-medium leading-relaxed">
                        1. Download your folder as a <span className="text-neutral-900 dark:text-neutral-100 font-bold">ZIP</span> from SharePoint.<br />
                        2. Unzip it on your computer.<br />
                        3. Click <span className="text-purple-600 dark:text-purple-400 font-bold">UPLOAD FOLDER</span> above and select the folder.<br />
                        <span className="text-[10px] opacity-70 italic">*This is the ONLY way to bypass Microsoft's private folder security.*</span>
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="flex justify-between items-center px-1">
                      <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest">COLOR OPTIONS{productForm.colors.length > 0 && ` (${productForm.colors.length})`}</Label>
                      <Button type="button" onClick={() => setProductForm({ ...productForm, colors: [...productForm.colors, { name: '', hex: '#000000', sku: '' }] })} variant="outline" className="h-7 text-[10px] font-black rounded-full px-3 dark:text-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">ADD COLOR</Button>
                    </div>
                    <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar">
                      {productForm.colors.map((c, idx) => (
                        <div key={idx} className="bg-neutral-50 dark:bg-neutral-900 p-2 rounded-xl space-y-2">
                        <div className="flex gap-2 items-center">
                          <div className="w-8 h-8 shrink-0 rounded-lg shadow-inner border border-white/30" style={{ background: getColorBackground(c.name, c.hex) }} />
                          <input type="color" value={c.hex} onChange={e => {
                            const newColors = [...productForm.colors];
                            newColors[idx].hex = e.target.value;
                            setProductForm({ ...productForm, colors: newColors });
                          }} className="w-8 h-8 rounded-lg cursor-pointer border-none bg-transparent" />
                          <Input placeholder="Color Name" value={c.name} onChange={e => {
                            const newColors = [...productForm.colors];
                            const name = e.target.value;
                            newColors[idx].name = name;

                            // Auto-Lookup Hex based on name
                            const upperName = name.trim().toUpperCase();
                            if (COLOR_HEX_MAP[upperName]) {
                              newColors[idx].hex = COLOR_HEX_MAP[upperName];
                            }

                            setProductForm({ ...productForm, colors: newColors });
                          }} title={c.name} className="h-9 min-w-0 rounded-lg border-none shadow-sm text-xs flex-1 dark:bg-neutral-800 dark:text-neutral-100" />
                          <button type="button" onClick={() => setProductForm({ ...productForm, colors: productForm.colors.filter((_, i) => i !== idx) })} className="p-1.5 shrink-0 text-red-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                        </div>
                        <div className="flex gap-2 items-center pl-[72px]">
                          <Input placeholder="SKU (e.g. INV31686)" value={c.sku || ''} onChange={e => {
                            const newColors = [...productForm.colors];
                            newColors[idx].sku = e.target.value;
                            setProductForm({ ...productForm, colors: newColors });
                          }} className="h-8 min-w-0 rounded-lg border-none shadow-sm text-xs flex-1 dark:bg-neutral-800 dark:text-neutral-100" />
                          <span className="shrink-0 text-[10px] font-black text-neutral-400 uppercase tracking-wider">Stock {c.stock ?? 0}</span>
                        </div>
                        </div>
                      ))}
                      {productForm.colors.length === 0 && <p className="text-[10px] text-neutral-400 italic text-center py-4">No color variants added yet.</p>}
                    </div>
                  </div>
                </div>

                {/* Technical Specifications */}
                <div className="space-y-4">
                  <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest ml-1">Technical Specifications</Label>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-neutral-50 dark:bg-neutral-900/50 p-6 rounded-[32px]">
                    <div className="space-y-1.5"><Label className="text-[10px] font-black ml-1 dark:text-neutral-300">HEIGHT (IN)</Label><Input value={productForm.height} onChange={e => setProductForm({ ...productForm, height: e.target.value })} className="h-11 rounded-xl border-none shadow-sm text-sm dark:bg-neutral-900 dark:text-neutral-100" /></div>
                    <div className="space-y-1.5"><Label className="text-[10px] font-black ml-1 dark:text-neutral-300">DIMENSION (L W D)</Label><Input value={productForm.dimension} onChange={e => setProductForm({ ...productForm, dimension: e.target.value })} className="h-11 rounded-xl border-none shadow-sm text-sm dark:bg-neutral-900 dark:text-neutral-100" /></div>
                    <div className="space-y-1.5"><Label className="text-[10px] font-black ml-1 dark:text-neutral-300 uppercase tracking-widest">Next Stock Date</Label><Input type="date" value={productForm.next_stock_date} onChange={e => setProductForm({ ...productForm, next_stock_date: e.target.value })} className="h-11 rounded-xl border-none shadow-sm text-sm dark:bg-neutral-900 dark:text-neutral-100" /></div>
                    <div className="space-y-1.5"><Label className="text-[10px] font-black ml-1 dark:text-neutral-300">LITER CAPACITY</Label><Input value={productForm.liter_capacity} onChange={e => setProductForm({ ...productForm, liter_capacity: e.target.value })} className="h-11 rounded-xl border-none shadow-sm text-sm dark:bg-neutral-900 dark:text-neutral-100" placeholder="e.g. 35L" /></div>
                    <div className="space-y-1.5"><Label className="text-[10px] font-black ml-1 dark:text-neutral-300">MAIN MATERIAL</Label><Input value={productForm.material} onChange={e => setProductForm({ ...productForm, material: e.target.value })} className="h-11 rounded-xl border-none shadow-sm text-sm dark:bg-neutral-900 dark:text-neutral-100" /></div>
                    <div className="space-y-1.5"><Label className="text-[10px] font-black ml-1 dark:text-neutral-300">MAIN COMPARTMENT</Label><Input value={productForm.main_compartment} onChange={e => setProductForm({ ...productForm, main_compartment: e.target.value })} className="h-11 rounded-xl border-none shadow-sm text-sm dark:bg-neutral-900 dark:text-neutral-100" /></div>
                    <div className="space-y-1.5"><Label className="text-[10px] font-black ml-1 dark:text-neutral-300">POCKET COMPARTMENT</Label><Input value={productForm.pocket_compartment} onChange={e => setProductForm({ ...productForm, pocket_compartment: e.target.value })} className="h-11 rounded-xl border-none shadow-sm text-sm dark:bg-neutral-900 dark:text-neutral-100" /></div>
                    <div className="space-y-1.5"><Label className="text-[10px] font-black ml-1 dark:text-neutral-300">LAPTOP SPACE</Label><Input value={productForm.laptop_compartment} onChange={e => setProductForm({ ...productForm, laptop_compartment: e.target.value })} className="h-11 rounded-xl border-none shadow-sm text-sm dark:bg-neutral-900 dark:text-neutral-100" /></div>
                    <div className="space-y-1.5"><Label className="text-[10px] font-black ml-1 dark:text-neutral-300">RAIN COVER</Label><Input value={productForm.rain_cover} onChange={e => setProductForm({ ...productForm, rain_cover: e.target.value })} className="h-11 rounded-xl border-none shadow-sm text-sm dark:bg-neutral-900 dark:text-neutral-100" /></div>
                  </div>
                </div>

                {/* Categorization & Inventory */}
                {/* Categorization & Inventory */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-6 px-1">
                  <div className="space-y-2">
                    <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest">STOCK</Label>
                    <Input type="number" value={productForm.stock} onChange={e => setProductForm({ ...productForm, stock: e.target.value })} required className="h-12 rounded-2xl bg-white dark:bg-neutral-900 border-2 border-neutral-100 dark:border-neutral-700 text-base font-bold dark:text-neutral-100" />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest">CATEGORY</Label>
                    <select
                      value={productForm.category}
                      onChange={e => setProductForm({ ...productForm, category: e.target.value, sub_category: '' })}
                      className="h-12 w-full rounded-2xl bg-white dark:bg-neutral-900 border-2 border-neutral-100 dark:border-neutral-700 text-base font-bold px-4 appearance-none outline-none focus:border-neutral-900 dark:focus:border-white transition-colors dark:text-neutral-100"
                    >
                      {Object.entries(CATEGORY_STRUCTURE).map(([key, { label }]) => (
                        <option key={key} value={key}>{label}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest">SUB-CATEGORY</Label>
                    <select
                      value={productForm.sub_category}
                      onChange={e => setProductForm({ ...productForm, sub_category: e.target.value })}
                      className="h-12 w-full rounded-2xl bg-white dark:bg-neutral-900 border-2 border-neutral-100 dark:border-neutral-700 text-base font-bold px-4 appearance-none outline-none focus:border-neutral-900 dark:focus:border-white transition-colors dark:text-neutral-100"
                    >
                      <option value="">Select...</option>
                      {CATEGORY_STRUCTURE[productForm.category]?.sub.map((sub) => (
                        <option key={sub} value={sub}>{sub}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest">DESIGN GROUP</Label>
                    <Input
                      value={productForm.design_group}
                      onChange={e => setProductForm({ ...productForm, design_group: e.target.value })}
                      placeholder="Optional (e.g. Vintage)"
                      className="h-12 rounded-2xl bg-white dark:bg-neutral-900 border-2 border-neutral-100 dark:border-neutral-700 text-base font-bold dark:text-neutral-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 p-6 bg-neutral-900 rounded-[32px] text-white">
                  <div className="flex items-center gap-3 bg-white/5 p-4 rounded-2xl hover:bg-white/10 transition-colors">
                    <input type="checkbox" checked={productForm.is_new} onChange={e => setProductForm({ ...productForm, is_new: e.target.checked })} className="w-6 h-6 rounded-lg accent-blue-500" />
                    <Label className="font-black text-xs uppercase tracking-widest">New Arrival</Label>
                  </div>
                  <div className="flex items-center gap-3 bg-white/5 p-4 rounded-2xl hover:bg-white/10 transition-colors">
                    <input type="checkbox" checked={productForm.is_featured} onChange={e => setProductForm({ ...productForm, is_featured: e.target.checked })} className="w-6 h-6 rounded-lg accent-blue-500" />
                    <Label className="font-black text-xs uppercase tracking-widest">Best Seller</Label>
                  </div>
                  <div className="flex items-center gap-3 bg-white/5 p-4 rounded-2xl hover:bg-white/10 transition-colors">
                    <input type="checkbox" checked={productForm.is_upcoming} onChange={e => setProductForm({ ...productForm, is_upcoming: e.target.checked })} className="w-6 h-6 rounded-lg accent-blue-500" />
                    <Label className="font-black text-xs uppercase tracking-widest">Upcoming</Label>
                  </div>
                </div>

                <Button type="submit" className="w-full h-20 bg-blue-600 hover:bg-blue-700 text-white font-black rounded-[32px] shadow-2xl shadow-blue-200 uppercase tracking-[0.2em] text-sm flex gap-3 group transition-all active:scale-[0.98]">
                  <Download className="w-5 h-5 group-hover:-translate-y-1 transition-transform" />
                  DEPLOY TO CATALOGUE
                </Button>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog open={distDialogOpen} onOpenChange={setDistDialogOpen}>
            <DialogContent className="w-[95vw] max-w-2xl rounded-[40px] p-6 md:p-10 max-h-[90vh] overflow-y-auto bg-white dark:bg-black border-none shadow-2xl">
              <DialogHeader className="mb-6">
                <DialogTitle className="text-3xl font-black text-neutral-900 dark:text-neutral-100">
                  {editingDistributor ? 'Edit User' : 'Register User'}
                </DialogTitle>
              </DialogHeader>
              <form onSubmit={handleDistributorSubmit} className="space-y-6">

                {/* Role Selector — only shown to super_admin when creating a new user */}

                {/* Core fields — always shown */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-neutral-900 dark:text-neutral-100">NAME</Label>
                    <Input value={distributorForm.name} onChange={e => setDistributorForm({ ...distributorForm, name: e.target.value })} required className="h-12 rounded-2xl bg-white dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700" />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-neutral-900 dark:text-neutral-100">EMAIL</Label>
                    <Input type="email" autoComplete="off" value={distributorForm.email} onChange={e => setDistributorForm({ ...distributorForm, email: e.target.value })} required className="h-12 rounded-2xl bg-white dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-neutral-900 dark:text-neutral-100">{editingDistributor ? 'NEW PASSWORD (OPTIONAL)' : 'PASSWORD'}</Label>
                    <Input
                      type="password"
                      autoComplete="new-password"
                      value={distributorForm.password}
                      onChange={e => setDistributorForm({ ...distributorForm, password: e.target.value })}
                      required={!editingDistributor}
                      className="h-12 rounded-2xl bg-white dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700"
                      placeholder={editingDistributor ? "Leave blank to keep current" : ""}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-neutral-900 dark:text-neutral-100">PHONE</Label>
                    <Input type="tel" inputMode="tel" value={distributorForm.phone} onChange={e => setDistributorForm({ ...distributorForm, phone: e.target.value })} className="h-12 rounded-2xl bg-white dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700" />
                  </div>
                </div>

                {/* Distributor-only fields */}
                {distributorForm.role === 'distributor' && (
                  <>
                    <div className="space-y-2">
                      <Label className="text-neutral-900 dark:text-neutral-100 uppercase tracking-widest text-[10px] font-black">City</Label>
                      <Input value={distributorForm.city} onChange={e => setDistributorForm({ ...distributorForm, city: e.target.value })} placeholder="Enter city name" className="h-12 rounded-2xl bg-white dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700" />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-neutral-900 dark:text-neutral-100 uppercase tracking-widest text-[10px] font-black">GST Number</Label>
                      <Input value={distributorForm.gst_number} onChange={e => setDistributorForm({ ...distributorForm, gst_number: e.target.value })} placeholder="GSTIN" className="h-12 rounded-2xl bg-white dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700" />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-neutral-900 dark:text-neutral-100 uppercase tracking-widest text-[10px] font-black">Address</Label>
                      <Textarea value={distributorForm.address} onChange={e => setDistributorForm({ ...distributorForm, address: e.target.value })} placeholder="Full address" className="rounded-2xl min-h-[80px] bg-white dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700" />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-neutral-900 dark:text-neutral-100 uppercase tracking-widest text-[10px] font-black">Assign Salesperson</Label>
                      <select
                        value={distributorForm.salesperson_id}
                        onChange={e => {
                          const sp = salesPersons.find(s => s.id === e.target.value);
                          setDistributorForm({ ...distributorForm, salesperson_id: e.target.value, salesperson_name: sp?.name || '' });
                        }}
                        className="w-full h-12 rounded-2xl px-4 bg-white dark:bg-neutral-900 dark:text-neutral-100 border border-neutral-200 dark:border-neutral-700 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-neutral-900"
                      >
                        <option value="">— None —</option>
                        {salesPersons.map(sp => (
                          <option key={sp.id} value={sp.id}>{sp.name}{sp.zone ? ` (${sp.zone})` : ''}</option>
                        ))}
                      </select>
                      {salesPersons.length === 0 && (
                        <p className="text-[10px] text-neutral-400">No salespersons found. Add one from the Users tab first.</p>
                      )}
                    </div>
                  </>
                )}

                {/* Sales-only fields */}
                {distributorForm.role === 'sales' && (
                  <div className="space-y-2">
                    <Label className="text-neutral-900 dark:text-neutral-100 uppercase tracking-widest text-[10px] font-black">City</Label>
                    <Input value={distributorForm.zone} onChange={e => setDistributorForm({ ...distributorForm, zone: e.target.value })} placeholder="e.g. Mumbai, Pune, Madurai" className="h-12 rounded-2xl bg-white dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700" />
                    <p className="text-[9px] text-neutral-400 font-medium">List cities separated by commas. Salesperson will receive alerts for these cities.</p>
                  </div>
                )}

                <Button type="submit" className="w-full h-16 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-black rounded-2xl shadow-xl hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-all uppercase tracking-[0.2em] text-[10px]">
                  {editingDistributor ? 'Save Updates' : `Register ${distributorForm.role === 'distributor' ? 'Distributor' : distributorForm.role === 'warehouse' ? 'Warehouse User' : distributorForm.role === 'sales' ? 'Sales User' : 'User'}`}
                </Button>
              </form>
            </DialogContent>
          </Dialog>

          <ConfirmDialog
            open={confirmState.open}
            onOpenChange={(open) => setConfirmState(prev => ({ ...prev, open }))}
            title={confirmState.title}
            description={confirmState.description}
            onConfirm={confirmState.onConfirm}
            type={confirmState.type}
          />
          {/* Banner Dialog */}
          <Dialog open={bannerDialogOpen} onOpenChange={setBannerDialogOpen}>
            <DialogContent className="max-w-2xl rounded-[40px] p-10 border-none shadow-2xl bg-white dark:bg-black">
              <DialogHeader className="mb-8">
                <DialogTitle className="text-3xl font-black text-neutral-900 dark:text-neutral-100 flex items-center gap-3">
                  <Zap className="text-orange-500" />
                  {editingBanner ? 'Edit Banner' : 'New Hero Banner'}
                </DialogTitle>
              </DialogHeader>

              <form onSubmit={handleBannerSubmit} className="space-y-6">
                <div className="space-y-2">
                  <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest ml-1">Banner Image URL</Label>
                  <div className="flex gap-2">
                    <Input
                      value={bannerForm.url}
                      onChange={e => setBannerForm({ ...bannerForm, url: e.target.value })}
                      className="h-14 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border-none shadow-inner dark:text-neutral-100 flex-1"
                      placeholder="/hero1.png or external URL"
                    />
                    <div className="relative">
                      <input
                        type="file"
                        id="banner-image-upload"
                        className="hidden"
                        onChange={handleImageUpload}
                        accept="image/*"
                      />
                      <Button
                        type="button"
                        onClick={() => document.getElementById('banner-image-upload').click()}
                        className="h-14 px-6 rounded-2xl bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold hover:bg-neutral-200"
                      >
                        <ImagePlus className="w-5 h-5" />
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest ml-1">Main Title (Optional)</Label>
                    <Input
                      value={bannerForm.title}
                      onChange={e => setBannerForm({ ...bannerForm, title: e.target.value })}
                      className="h-14 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border-none shadow-inner dark:text-neutral-100"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest ml-1">Accent Tag (Optional)</Label>
                    <Input
                      value={bannerForm.tag}
                      onChange={e => setBannerForm({ ...bannerForm, tag: e.target.value })}
                      className="h-14 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border-none shadow-inner dark:text-neutral-100"
                      placeholder="ELEGANT TRAVEL"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest ml-1">Subtitle / Description (Optional)</Label>
                  <Input
                    value={bannerForm.subtitle}
                    onChange={e => setBannerForm({ ...bannerForm, subtitle: e.target.value })}
                    className="h-14 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border-none shadow-inner dark:text-neutral-100"
                  />
                </div>

                <div className="flex items-center gap-3 p-4 bg-neutral-50 dark:bg-neutral-900/50 rounded-2xl">
                  <input
                    type="checkbox"
                    checked={bannerForm.active}
                    onChange={e => setBannerForm({ ...bannerForm, active: e.target.checked })}
                    className="w-5 h-5 accent-neutral-900 dark:accent-white"
                  />
                  <Label className="font-bold text-neutral-700 dark:text-neutral-300">Display this banner on Landing Page</Label>
                </div>

                <div className="flex gap-4 pt-4">
                  <Button type="button" variant="outline" className="flex-1 h-14 rounded-2xl font-bold border-2 dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800" onClick={() => setBannerDialogOpen(false)}>Cancel</Button>
                  <Button type="submit" className="flex-1 h-14 rounded-2xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-black uppercase text-xs tracking-widest hover:bg-neutral-800 dark:hover:bg-neutral-200">
                    {editingBanner ? 'Save Changes' : 'Publish Banner'}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>

          {/* Price Edit Dialog */}
          <Dialog open={!!editingPriceOrder} onOpenChange={() => setEditingPriceOrder(null)}>
            <DialogContent className="max-w-sm rounded-[32px] p-8 border-none shadow-2xl bg-white dark:bg-black">
              <DialogHeader>
                <DialogTitle className="text-2xl font-black text-neutral-900 dark:text-neutral-100 mb-2">Adjust Order Value</DialogTitle>
              </DialogHeader>
              <div className="space-y-6 pt-4">
                <div>
                  <Label className="text-[10px] font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest">New Total Amount (₹)</Label>
                  <Input
                    type="number"
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    className="h-14 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border-none mt-2 font-black text-lg dark:text-neutral-100"
                  />
                </div>
                <div className="flex gap-4">
                  <Button variant="outline" className="flex-1 h-12 rounded-xl font-bold dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800" onClick={() => setEditingPriceOrder(null)}>Cancel</Button>
                  <Button className="flex-1 h-12 rounded-xl bg-neutral-900 dark:bg-white dark:text-neutral-900 font-bold hover:bg-neutral-800 dark:hover:bg-neutral-200" onClick={handleUpdateOrderPrice}>Update</Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </div>
  );
};

export default AdminDashboard;
