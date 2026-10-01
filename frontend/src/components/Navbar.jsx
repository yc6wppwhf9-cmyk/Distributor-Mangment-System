import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { ShoppingCart, ShoppingBag, User, Menu, X, ArrowRight, Search, Package, LogOut, LayoutDashboard, Trash2, ChevronDown, FileText, Sun, Moon, Monitor, Wifi, WifiOff } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import { isAuthenticated, getUser, logout, isAdmin, isSuperAdmin, isWarehouse, isSales, isManagement } from '../utils/auth';
import api, { getImgUrl } from '@/utils/api';
import ThemeToggle from './ThemeToggle';

const Navbar = ({ cartCount = 0 }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cartSidebarOpen, setCartSidebarOpen] = useState(false);
  const [cartItems, setCartItems] = useState([]);
  const [loadingCart, setLoadingCart] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [categoryList, setCategoryList] = useState([]);
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  const navigate = useNavigate();
  const location = useLocation();
  const user = getUser();

  // Scroll Detection for Premium Header Effect
  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    const handleOnline = () => { setIsOnline(true); toast.success("You are back online!"); };
    const handleOffline = () => { setIsOnline(false); toast.error("You are now in offline mode."); };

    window.addEventListener('scroll', handleScroll);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const handleOpenCart = () => {
      setCartSidebarOpen(true);
      fetchCart();
    };
    window.addEventListener('openCart', handleOpenCart);
    fetchCategories();
    return () => window.removeEventListener('openCart', handleOpenCart);
  }, []);

  const fetchCategories = async () => {
    try {
      const res = await api.get('/categories');
      setCategoryList(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error("Failed to fetch categories", err);
    }
  };

  const fetchCart = async () => {
    if (!isAuthenticated()) return;
    setLoadingCart(true);
    try {
      const res = await api.get('/cart');
      const items = res.data.items || [];

      // Use details provided by optimized backend
      const enhancedItems = items.map(item => ({
        ...item,
        product_name: item.product_name || 'Unknown',
        image: item.product_image || (item.images ? item.images[0] : null)
      }));

      setCartItems(enhancedItems);
    } catch (err) {
      console.error('Failed to fetch cart:', err);
    } finally {
      setLoadingCart(false);
    }
  };

  const removeItem = async (prodId, color) => {
    try {
      await api.post('/cart/remove', null, { params: { product_id: prodId, color } });
      fetchCart();
      window.dispatchEvent(new Event('cartUpdated'));
    } catch (err) {
      console.error(err);
    }
  };

  const categories = [
    { name: 'Backpack', slug: 'backpacks' },
    { name: 'Travelling Bag', slug: 'travelling-bag' },
    { name: 'Accessories', slug: 'accessories' }
  ];

  const handleSearch = async (e) => {
    const query = e.target.value;
    setSearchQuery(query);
    if (query.length > 2) {
      try {
        const res = await api.get(`/products?search=${query}&is_upcoming=false`);
        setSearchResults(res.data.slice(0, 5));
      } catch (err) {
        console.error(err);
      }
    } else {
      setSearchResults([]);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const navClass = `fixed w-full top-0 z-[60] transition-all duration-300 font-['Outfit'] ${scrolled
    ? 'bg-white/95 dark:bg-black/95 backdrop-blur-xl shadow-sm border-b border-neutral-100/50 dark:border-neutral-800/50 py-0'
    : 'bg-white dark:bg-black border-b border-transparent py-1'
    }`;

  return (
    <>
      <nav className={navClass}>
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-12">
          {/* Mobile Layout (lg:hidden) */}
          <div className="flex lg:hidden items-center justify-between h-14 relative">
            {/* Left: Menu & Search */}
            <div className="flex items-center gap-1">
              <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="text-slate-900 dark:text-white min-w-[44px] min-h-[44px] flex items-center justify-center">
                <Menu className="w-6 h-6 stroke-[1.5]" />
              </button>
              <button onClick={() => setShowSearch(true)} className="text-slate-900 dark:text-white min-w-[44px] min-h-[44px] flex items-center justify-center">
                <Search className="w-5 h-5 stroke-[2]" />
              </button>
            </div>

            {/* Center: Logo */}
            <div className="absolute left-1/2 -translate-x-1/2">
              <Link to="/">
                <img src="/Priority Logo.V2.png" alt="Priority Bags" className="h-9 w-auto object-contain" />
              </Link>
            </div>

            {/* Right: User & Cart */}
            <div className="flex items-center gap-1">
              {isAuthenticated() ? (
                <Link to={isSuperAdmin() ? '/admin' : (isAdmin() ? '/admin' : (isWarehouse() ? '/warehouse' : (isSales() ? '/sales' : (isManagement() ? '/management' : '/dashboard'))))} className="text-slate-900 dark:text-white min-w-[44px] min-h-[44px] flex items-center justify-center">
                  <User className="w-5 h-5 stroke-[2]" />
                </Link>
              ) : (
                <Link to="/login" className="text-slate-900 dark:text-white min-w-[44px] min-h-[44px] flex items-center justify-center">
                  <User className="w-5 h-5 stroke-[2]" />
                </Link>
              )}

              {!isSuperAdmin() && !isWarehouse() && !isSales() && !isManagement() && (
                <button
                  onClick={() => { setCartSidebarOpen(true); fetchCart(); }}
                  className="text-slate-900 dark:text-white relative min-w-[44px] min-h-[44px] flex items-center justify-center"
                >
                  <ShoppingBag className="w-5 h-5 stroke-[2]" />
                  {cartCount > 0 && (
                    <span className="absolute top-2 right-2 w-2 h-2 bg-red-600 rounded-full" />
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Offline Badge Mobile: Stays below the navbar */}
          {!isOnline && (
            <div className="lg:hidden absolute top-14 left-0 right-0 h-8 bg-red-600 flex items-center justify-center gap-2">
              <WifiOff className="w-3 h-3 text-white" />
              <span className="text-[10px] font-black text-white uppercase tracking-widest">Offline Mode</span>
            </div>
          )}

          {/* Desktop Layout (hidden lg:flex) */}
          <div className="hidden lg:flex justify-between items-center h-16">
            <Link to="/" className="flex items-center group mr-8">
              <img src="/Priority Logo.V2.png" alt="Priority Bags" className="h-10 w-auto object-contain transition-transform group-hover:scale-105" />
            </Link>

            <div className="flex-1 flex items-center justify-center space-x-12">
              {isSuperAdmin() ? (
                <>

                  <Link to="/admin" className="relative text-sm font-bold text-slate-900 dark:text-white uppercase tracking-widest hover:text-red-600 transition-colors group py-2">
                    OVERVIEW
                    <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-red-600 transition-all duration-300 group-hover:w-full"></span>
                  </Link>
                  <Link to="/admin/analytics" className="relative text-sm font-bold text-slate-900 dark:text-white uppercase tracking-widest hover:text-red-600 transition-colors group py-2">
                    STOCK & SALES
                    <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-red-600 transition-all duration-300 group-hover:w-full"></span>
                  </Link>
                  <Link to="/admin/reports" className="relative text-sm font-bold text-slate-900 dark:text-white uppercase tracking-widest hover:text-red-600 transition-colors group py-2">
                    REPORTS
                    <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-red-600 transition-all duration-300 group-hover:w-full"></span>
                  </Link>
                </>
              ) : isWarehouse() ? (
                <>
                  <Link to="/warehouse" className="relative text-sm font-bold text-slate-900 dark:text-white uppercase tracking-widest hover:text-red-600 transition-colors group py-2">
                    ORDERS
                    <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-red-600 transition-all duration-300 group-hover:w-full"></span>
                  </Link>
                </>
              ) : isSales() ? (
                <>
                  <Link to="/sales" className="relative text-sm font-bold text-slate-900 dark:text-white uppercase tracking-widest hover:text-red-600 transition-colors group py-2">
                    ORDERS
                    <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-red-600 transition-all duration-300 group-hover:w-full"></span>
                  </Link>
                </>
              ) : isManagement() ? (
                <>
                  <Link to="/management" className="relative text-sm font-bold text-slate-900 dark:text-white uppercase tracking-widest hover:text-red-600 transition-colors group py-2">
                    DASHBOARD
                    <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-red-600 transition-all duration-300 group-hover:w-full"></span>
                  </Link>
                </>
              ) : (
                <>
                  {[{ name: 'BACKPACK', slug: 'backpacks' }, { name: 'LUGGAGE', slug: 'travelling-bag' }, { name: 'ACCESSORIES', slug: 'accessories' }].map((cat) => (
                    <Link key={cat.slug} to={`/category/${cat.slug}`} className="relative text-sm font-bold text-slate-900 dark:text-white uppercase tracking-widest hover:text-red-600 transition-colors group py-2">
                      {cat.name}
                      <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-red-600 transition-all duration-300 group-hover:w-full"></span>
                    </Link>
                  ))}

                  {(() => {
                    const subCatalogs = [];
                    categoryList.forEach(cat => {
                      if (cat.sub_category_catalogs) {
                        Object.entries(cat.sub_category_catalogs).forEach(([subName, url]) => {
                          if (url) subCatalogs.push({ name: subName, url });
                        });
                      }
                    });
                    if (subCatalogs.length === 0) return null;
                    return (
                      <div className="relative group py-2">
                        <button className="flex items-center gap-1 text-sm font-bold text-slate-900 dark:text-white uppercase tracking-widest hover:text-red-600">CATALOGUES</button>
                        <div className="absolute top-full left-1/2 -translate-x-1/2 pt-4 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-300 z-50">
                          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl shadow-2xl p-4 min-w-[200px]">
                            {subCatalogs.map((ctg, idx) => (
                              <a key={idx} href={ctg.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors text-slate-700 dark:text-slate-300 hover:text-red-600">
                                <FileText className="w-4 h-4" />
                                <span className="text-xs font-bold uppercase">{ctg.name} Catalogue</span>
                              </a>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </>
              )}
            </div>

            <div className="flex items-center gap-8 ml-auto">
              {!isOnline && (
                <div className="flex items-center gap-2 px-3 py-1.5 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-full animate-pulse">
                  <WifiOff className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                  <span className="text-[10px] font-black text-red-600 dark:text-red-400 uppercase tracking-widest">Offline</span>
                </div>
              )}

              {!isSuperAdmin() && !isWarehouse() && !isSales() && !isManagement() && (
                <button onClick={() => setShowSearch(true)} className="text-slate-900 dark:text-white hover:text-red-600 group">
                  <Search className="w-5 h-5 md:w-6 md:h-6 stroke-[2] group-hover:scale-110 transition-transform" />
                </button>
              )}

              {isAuthenticated() ? (
                <>
                  <Link to={isSuperAdmin() ? '/admin' : (isAdmin() ? '/admin' : (isWarehouse() ? '/warehouse' : (isSales() ? '/sales' : (isManagement() ? '/management' : '/dashboard'))))} className="text-slate-900 dark:text-white hover:text-red-600 group" title="Account">
                    <User className="w-5 h-5 md:w-6 md:h-6 stroke-[2]" />
                  </Link>
                  <button onClick={handleLogout} className="text-slate-900 dark:text-white hover:text-red-600 group" title="Sign Out">
                    <LogOut className="w-5 h-5 md:w-6 md:h-6 stroke-[2]" />
                  </button>
                </>
              ) : (
                <Link to="/login" className="text-slate-900 dark:text-white hover:text-red-600">
                  <User className="w-5 h-5 md:w-6 md:h-6 stroke-[2]" />
                </Link>
              )}

              {!isSuperAdmin() && !isWarehouse() && !isSales() && !isManagement() && (
                <button onClick={() => { setCartSidebarOpen(true); fetchCart(); }} className="text-slate-900 dark:text-white hover:text-red-600 relative group">
                  <ShoppingCart className="w-5 h-5 md:w-6 md:h-6 stroke-[2] group-hover:scale-110" />
                  {cartCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-[20px] bg-red-600 text-white text-[10px] font-black rounded-full flex items-center justify-center shadow-lg border-2 border-white dark:border-slate-900 px-1">
                      {cartCount}
                    </span>
                  )}
                </button>
              )}
              <ThemeToggle />
            </div>
          </div>
        </div>
      </nav>

      {/* Mobile Menu Sidebar */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileMenuOpen(false)} className="fixed inset-0 bg-black/40 z-[90] lg:hidden backdrop-blur-sm" />
            <motion.div initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ type: "tween", duration: 0.15, ease: "easeOut" }} className="fixed top-0 left-0 bottom-0 w-[85%] max-w-[320px] bg-white dark:bg-black z-[100] lg:hidden shadow-2xl font-['Outfit']">
              <div className="p-6 h-full flex flex-col">
                <div className="flex items-center justify-between mb-8">
                  <img src="/Priority Logo.V2.png" alt="Priority" className="h-8 w-auto" />
                  <button onClick={() => setMobileMenuOpen(false)} className="p-2 hover:bg-slate-50 dark:hover:bg-slate-900 rounded-full">
                    <X className="w-6 h-6 text-slate-400" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto space-y-2">
                  <p className="text-[10px] font-black text-slate-300 uppercase tracking-widest px-4 mb-2">Collections</p>
                  {isSuperAdmin() ? (
                    <>
                      <Link to="/admin" onClick={() => setMobileMenuOpen(false)} className="block px-4 py-4 text-slate-900 dark:text-white text-sm font-bold uppercase tracking-widest hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl transition-all border-b border-slate-50 dark:border-slate-800/50 last:border-0">
                        OVERVIEW
                      </Link>
                      <Link to="/admin/analytics" onClick={() => setMobileMenuOpen(false)} className="block px-4 py-4 text-slate-900 dark:text-white text-sm font-bold uppercase tracking-widest hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl transition-all border-b border-slate-50 dark:border-slate-800/50 last:border-0">
                        STOCK & SALES
                      </Link>
                      <Link to="/admin/reports" onClick={() => setMobileMenuOpen(false)} className="block px-4 py-4 text-slate-900 dark:text-white text-sm font-bold uppercase tracking-widest hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl transition-all border-b border-slate-50 dark:border-slate-800/50 last:border-0">
                        REPORTS
                      </Link>
                    </>
                  ) : isWarehouse() ? (
                    <>
                      <Link to="/warehouse" onClick={() => setMobileMenuOpen(false)} className="block px-4 py-4 text-slate-900 dark:text-white text-sm font-bold uppercase tracking-widest hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl transition-all border-b border-slate-50 dark:border-slate-800/50 last:border-0">
                        ORDERS
                      </Link>
                    </>
                  ) : isSales() ? (
                    <>
                      <Link to="/sales" onClick={() => setMobileMenuOpen(false)} className="block px-4 py-4 text-slate-900 dark:text-white text-sm font-bold uppercase tracking-widest hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl transition-all border-b border-slate-50 dark:border-slate-800/50 last:border-0">
                        ORDERS
                      </Link>
                    </>
                  ) : isManagement() ? (
                    <>
                      <Link to="/management" onClick={() => setMobileMenuOpen(false)} className="block px-4 py-4 text-slate-900 dark:text-white text-sm font-bold uppercase tracking-widest hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl transition-all border-b border-slate-50 dark:border-slate-800/50 last:border-0">
                        DASHBOARD
                      </Link>
                    </>
                  ) : (
                    [{ name: 'Backpack', slug: 'backpacks' }, { name: 'Travelling Bag', slug: 'travelling-bag' }, { name: 'Accessories', slug: 'accessories' }].map((cat) => (
                      <Link key={cat.slug} to={`/category/${cat.slug}`} onClick={() => setMobileMenuOpen(false)} className="block px-4 py-4 text-slate-900 dark:text-white text-sm font-bold uppercase tracking-widest hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl transition-all border-b border-slate-50 dark:border-slate-800/50 last:border-0">
                        {cat.name}
                      </Link>
                    ))
                  )}
                  <div className="px-4 py-8 mt-4 border-t border-slate-100 dark:border-slate-800">
                    <p className="text-[10px] font-black text-slate-300 dark:text-slate-600 uppercase tracking-widest mb-4">Settings & Theme</p>
                    <div className="flex bg-slate-100 dark:bg-slate-900 rounded-2xl p-1 gap-1">
                      {[
                        { id: 'light', icon: Sun, label: 'Light' },
                        { id: 'dark', icon: Moon, label: 'Dark' },
                        { id: 'system', icon: Monitor, label: 'System' }
                      ].map((t) => (
                        <button
                          key={t.id}
                          onClick={() => {
                            const root = window.document.documentElement;
                            root.classList.remove('dark');
                            if (t.id === 'dark') root.classList.add('dark');
                            if (t.id === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches) root.classList.add('dark');
                            localStorage.setItem('theme', t.id);
                            window.dispatchEvent(new Event('storage')); // Trigger update across components
                          }}
                          className={`flex-1 flex flex-col items-center justify-center py-3 rounded-xl transition-all ${localStorage.getItem('theme') === t.id ? 'bg-white dark:bg-slate-800 text-red-600 shadow-sm' : 'text-slate-400'}`}
                        >
                          <t.icon className="w-4 h-4 mb-1" />
                          <span className="text-[10px] font-bold uppercase">{t.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="pt-6 border-t border-slate-100 dark:border-slate-800">
                  {isAuthenticated() ? (
                    <div className="space-y-4">
                      <Link
                        to={isAdmin() ? '/admin' : (isWarehouse() ? '/warehouse' : (isSales() ? '/sales' : (isManagement() ? '/management' : '/dashboard')))}
                        className="flex items-center gap-4 p-4 bg-slate-50 dark:bg-slate-900 rounded-2xl group"
                        onClick={() => setMobileMenuOpen(false)}
                      >
                        <div className="w-10 h-10 rounded-full bg-white dark:bg-slate-800 shadow-sm flex items-center justify-center">
                          <User className="w-5 h-5 text-slate-900 dark:text-white" />
                        </div>
                        <div className="flex-1">
                          <p className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">{user?.name}</p>
                          <p className="text-[10px] text-slate-500 font-medium">View Dashboard</p>
                        </div>
                      </Link>
                      <button onClick={() => { handleLogout(); setMobileMenuOpen(false); }} className="w-full py-3 flex items-center justify-center gap-2 text-red-600 text-xs font-black uppercase tracking-widest hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors">
                        <LogOut className="w-4 h-4" /> Sign Out
                      </button>
                    </div>
                  ) : (
                    <Link to="/login" onClick={() => setMobileMenuOpen(false)} className="flex items-center justify-center w-full py-4 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-xl font-black uppercase tracking-widest text-xs shadow-lg shadow-slate-200 dark:shadow-none">Login / Register</Link>
                  )}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Cart Sidebar */}
      <div className={`fixed inset-y-0 right-0 w-full sm:w-[480px] bg-white dark:bg-slate-950 shadow-2xl z-[200] transform transition-transform duration-500 [transition-timing-function:cubic-bezier(0.32,0.72,0,1)] font-['Outfit'] ${cartSidebarOpen ? 'translate-x-0' : 'translate-x-full'}`}>
        <div className="flex flex-col h-full bg-[#FCFCFD] dark:bg-slate-950">
          {/* Cart Header */}
          <div className="px-4 sm:px-8 py-5 sm:py-6 bg-white dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shadow-sm relative z-10">
            <div>
              <span className="text-red-500 font-black text-[10px] uppercase tracking-[0.3em] block mb-1">Your Selection</span>
              <h2 className="text-2xl font-black uppercase tracking-tighter text-slate-900 dark:text-white">Cart <span className="text-slate-300 dark:text-slate-600">Review</span></h2>
              {!loadingCart && (
                <span className="flex items-center gap-1 mt-1">
                  <span className="w-1.5 h-1.5 bg-green-500 rounded-full" />
                  <span className="text-[10px] font-bold text-green-600 dark:text-green-400">Saved to your account</span>
                </span>
              )}
            </div>
            <button onClick={() => setCartSidebarOpen(false)} className="p-2 hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl transition-colors group">
              <X className="w-6 h-6 text-slate-300 dark:text-slate-600 group-hover:text-slate-900 dark:group-hover:text-white transition-colors" />
            </button>
          </div>

          {/* Cart Items */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {loadingCart ? (
              <div className="flex flex-col items-center justify-center h-64 space-y-4">
                <div className="w-8 h-8 border-3 border-slate-200 dark:border-slate-800 border-t-slate-900 dark:border-t-white rounded-full animate-spin" />
                <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Loading Selection...</p>
              </div>
            ) : cartItems.length === 0 ? (
              <div className="text-center py-24 flex flex-col items-center">
                <div className="w-32 h-32 bg-slate-50 dark:bg-slate-900 rounded-full flex items-center justify-center mb-6">
                  <ShoppingBag className="w-12 h-12 text-slate-200 dark:text-slate-700" />
                </div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white uppercase tracking-tight mb-2">Cart is Empty</h3>
                <p className="text-slate-400 dark:text-slate-500 text-xs font-medium max-w-[200px] mb-8">Looks like you haven't made your choice yet.</p>
                <button
                  onClick={() => setCartSidebarOpen(false)}
                  className="px-8 py-3 bg-white dark:bg-slate-900 border-2 border-slate-900 dark:border-white text-slate-900 dark:text-white rounded-full font-black uppercase text-[10px] tracking-widest hover:bg-slate-900 dark:hover:bg-white hover:text-white dark:hover:text-slate-900 transition-all shadow-lg shadow-slate-100 dark:shadow-none"
                >
                  Start Shopping
                </button>
              </div>
            ) : (
              cartItems.map((item, idx) => (
                <div key={idx} className="group bg-white dark:bg-slate-900 p-4 rounded-[20px] border border-slate-100 dark:border-slate-800 flex gap-5 transition-all hover:shadow-xl hover:border-transparent hover:-translate-y-1">
                  <div className="w-20 h-24 bg-slate-50 dark:bg-slate-950 rounded-xl overflow-hidden flex-shrink-0 flex items-center justify-center">
                    <img
                      src={item.image ? getImgUrl(item.image) : `https://via.placeholder.com/150`}
                      alt={item.product_name}
                      className="w-full h-full object-contain p-2 mix-blend-multiply dark:mix-blend-normal group-hover:scale-110 transition-transform duration-500"
                    />
                  </div>
                  <div className="flex-1 flex flex-col justify-between py-1">
                    <div className="flex justify-between items-start">
                      <h4 className="font-black text-slate-900 dark:text-white text-sm uppercase tracking-tight leading-snug pr-4">
                        {item.product_name}
                      </h4>
                      <button
                        onClick={() => removeItem(item.product_id, item.color)}
                        className="text-slate-300 dark:text-slate-600 hover:text-red-500 dark:hover:text-red-400 transition-colors p-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-end justify-between mt-2">
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-0.5">Quantity: {item.quantity}</span>
                        <span className="text-[10px] font-bold text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded text-xs uppercase">{item.color}</span>
                      </div>
                      <span className="font-black text-slate-900 dark:text-white text-base tracking-tight">₹{(item.price * item.quantity).toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Cart Footer */}
          {cartItems.length > 0 && (
            <div className="p-4 sm:p-8 bg-white dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 shadow-[0_-10px_40px_rgba(0,0,0,0.03)] dark:shadow-none z-10">
              {/* Navigation links - hidden on mobile (tablet/large mobile) */}
              <div className="hidden md:flex items-center space-x-6">
                {isSuperAdmin() ? (
                  <>

                    <Link to="/admin" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 hover:text-red-600 transition-colors">Overview</Link>
                    <Link to="/admin/analytics" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 hover:text-red-600 transition-colors">Stock & Sales</Link>
                    <Link to="/admin/reports" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 hover:text-red-600 transition-colors">Reports</Link>
                  </>
                ) : (
                  <>
                    <Link to="/" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 hover:text-red-600 transition-colors">Home</Link>
                    <Link to="/category/all" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 hover:text-red-600 transition-colors">Shop</Link>
                  </>
                )}
              </div>        <div className="space-y-4 mb-6">
                <div className="flex justify-between items-end">
                  <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Total to pay</span>
                  <span className="text-3xl font-black text-slate-900 dark:text-white tracking-tighter leading-none">
                    ₹{cartItems.reduce((acc, item) => acc + (item.price * item.quantity), 0).toLocaleString()}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <button
                  onClick={() => { navigate('/cart'); setCartSidebarOpen(false); }}
                  className="py-4 rounded-2xl border-2 border-slate-100 dark:border-slate-800 text-slate-900 dark:text-white font-black uppercase text-[10px] tracking-widest hover:border-slate-900 dark:hover:border-white hover:bg-slate-50 dark:hover:bg-slate-900 transition-all"
                >
                  View Cart
                </button>
                <button
                  onClick={() => { navigate('/checkout'); setCartSidebarOpen(false); }}
                  className="py-4 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-black uppercase text-[10px] tracking-widest flex items-center justify-center gap-2 hover:bg-red-600 dark:hover:bg-slate-200 transition-all shadow-xl shadow-slate-900/20 dark:shadow-none active:scale-95"
                >
                  Checkout <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Overlay Background for Sidebar */}
      {
        cartSidebarOpen && (
          <div
            onClick={() => setCartSidebarOpen(false)}
            className="fixed inset-0 bg-slate-900/20 backdrop-blur-sm z-[150] transition-opacity duration-500 animate-in fade-in"
          />
        )
      }

      {/* Premium Professional Search Overlay */}
      <AnimatePresence>
        {showSearch && (
          <>
            {/* Backdrop with sophisticated blur */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              onClick={() => { setShowSearch(false); setSearchQuery(''); setSearchResults([]); }}
              className="fixed inset-0 z-[98] bg-slate-950/40 backdrop-blur-md"
            />

            {/* Elegant search panel dropping from top */}
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className="fixed top-0 left-0 right-0 z-[99] bg-white dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 shadow-2xl font-['Outfit']"
            >
              <div className="max-w-2xl mx-auto px-4 sm:px-6 py-4 md:py-6">
                {/* Search Input Area */}
                <div className="flex items-center gap-4">
                  <div className="flex-1 flex items-center bg-slate-100/50 dark:bg-slate-900/50 rounded-2xl px-4 border border-slate-200/50 dark:border-slate-800 transition-all duration-300 focus-within:bg-white dark:focus-within:bg-slate-900 focus-within:ring-4 focus-within:ring-red-500/5 focus-within:border-red-500/20">
                    <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 flex-shrink-0" />
                    <input
                      autoFocus
                      type="text"
                      placeholder="Search for bags, packs, accessories..."
                      className="flex-1 bg-transparent px-3 py-2.5 text-base font-bold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-600 outline-none"
                      value={searchQuery}
                      onChange={handleSearch}
                      onKeyDown={(e) => e.key === 'Escape' && setShowSearch(false)}
                    />
                    {searchQuery && (
                      <button
                        onClick={() => { setSearchQuery(''); setSearchResults([]); }}
                        className="p-1.5 text-slate-400 hover:text-red-500 transition-colors bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-100 dark:border-slate-700"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <button
                    onClick={() => { setShowSearch(false); setSearchQuery(''); setSearchResults([]); }}
                    className="text-[10px] font-black text-slate-500 hover:text-red-600 uppercase tracking-[0.2em] transition-colors"
                  >
                    Cancel
                  </button>
                </div>

                {/* Results Section */}
                {searchResults.length > 0 && (
                  <div className="mt-8 mb-2">
                    <p className="text-[10px] font-black text-slate-400 dark:text-slate-600 uppercase tracking-[0.3em] mb-6 px-2">Top Suggestions</p>
                    <div className="space-y-2">
                      {searchResults.map(p => (
                        <Link
                          key={p.id}
                          to={`/product/${p.id}`}
                          onClick={() => { setShowSearch(false); setSearchQuery(''); setSearchResults([]); }}
                          className="flex items-center gap-4 p-3 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-900/50 border border-transparent hover:border-slate-100 dark:hover:border-slate-800/50 transition-all duration-200 group"
                        >
                          <div className="w-14 h-14 bg-white dark:bg-slate-800 rounded-xl overflow-hidden flex-shrink-0 flex items-center justify-center p-2 shadow-sm border border-slate-100/50 dark:border-slate-700/50">
                            {p.images?.[0] && (
                              <img
                                src={getImgUrl(p.images[0], 120)}
                                className="w-full h-full object-contain group-hover:scale-110 transition-transform duration-500"
                                alt={p.name}
                              />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <h4 className="text-sm font-black text-slate-900 dark:text-white truncate uppercase tracking-tight group-hover:text-red-600 transition-colors">
                              {p.name}
                            </h4>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">{p.category?.replace('-', ' ')}</span>
                              <span className="w-1 h-1 rounded-full bg-slate-200 dark:bg-slate-800"></span>
                              <p className="text-xs font-black text-slate-900 dark:text-white">₹{Math.round(p.price).toLocaleString()}</p>
                            </div>
                          </div>
                          <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-red-600 transition-all -translate-x-2 group-hover:translate-x-0" />
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                {/* Empty State */}
                {searchQuery.length > 2 && searchResults.length === 0 && (
                  <div className="py-16 text-center">
                    <div className="w-16 h-16 bg-slate-50 dark:bg-slate-900 rounded-full flex items-center justify-center mx-auto mb-4">
                      <Search className="w-6 h-6 text-slate-200 dark:text-slate-800" />
                    </div>
                    <p className="text-sm font-black text-slate-900 dark:text-white mb-1 uppercase tracking-tight">No products found</p>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500">We couldn't find anything matching your search.</p>
                  </div>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
};

export default Navbar;
