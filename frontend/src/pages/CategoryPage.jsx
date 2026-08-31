import React, { useState, useEffect } from 'react';
import { useParams, Link, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { ShoppingBag, Filter, Plus, X, Grid2X2, LayoutList, Bell, BellOff } from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import api, { getImgUrl } from '@/utils/api';
import { isAuthenticated } from '../utils/auth';
import { motion, AnimatePresence } from 'framer-motion';

const getMOQ = (product) => {
  let moq;
  if (product.moq && product.moq > 1) moq = product.moq;
  else {
    const cat = (product.category || '').toLowerCase();
    const sub = (product.sub_category || '').toLowerCase();
    if (cat.includes('laptop') || sub.includes('laptop')) moq = 45;
    else if (cat.includes('luggage') || cat.includes('travelling') || sub.includes('luggage')) moq = 1;
    else moq = 60;
  }
  // Clearance rule: if remaining stock can't meet the configured MOQ,
  // the only orderable quantity is the entire remaining stock.
  if ((product.stock ?? 0) < moq) return product.stock ?? 0;
  return moq;
};

// Define the strict category structure to align frontend with user request
const CATEGORY_STRUCTURE = {
  'backpacks': { label: 'Backpack', sub: ['School', 'College', 'Laptop'] },
  'travelling-bag': { label: 'Luggage', sub: ['Duffle', 'Trekking', 'Hard Luggage'] },
  'accessories': { label: 'Accessories', sub: ['Pouches', 'Lunch Bags', 'Shopping Bag'] }
};

const CategoryPage = () => {
  const { slug } = useParams();
  const location = useLocation();
  const [category, setCategory] = useState(null);
  const [products, setProducts] = useState([]);
  const [selectedSubCategory, setSelectedSubCategory] = useState('all');
  const [cartCount, setCartCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [notifiedProducts, setNotifiedProducts] = useState(new Set());
  const [notifyLoading, setNotifyLoading] = useState(null);

  // Restore subcategory filter from URL ?sub= param (set by ProductDetail back button)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const subFromUrl = params.get('sub');
    if (subFromUrl) setSelectedSubCategory(decodeURIComponent(subFromUrl));
    else setSelectedSubCategory('all');
  }, [location.search]);

  // New State for Sorting & Filtering
  const [sortBy, setSortBy] = useState('newest'); // 'price-low', 'price-high', 'newest'
  const [priceRange, setPriceRange] = useState('all'); // 'all', 'under-500', '500-1000', 'above-1000'
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'list'
  const [inStockOnly, setInStockOnly] = useState(false);

  const SORT_OPTIONS = [
    { value: 'newest', label: 'Newest' },
    { value: 'price-low', label: 'Price: Low to High' },
    { value: 'price-high', label: 'Price: High to Low' },
  ];
  const activeSortLabel = SORT_OPTIONS.find(o => o.value === sortBy)?.label || 'Newest';
  const activeFilterCount = (priceRange !== 'all' ? 1 : 0) + (selectedSubCategory !== 'all' ? 1 : 0) + (sortBy !== 'newest' ? 1 : 0) + (inStockOnly ? 1 : 0);

  useEffect(() => {
    loadData();
  }, [slug]);

  const loadData = async () => {
    setLoading(true);
    try {
      const isNewArrivals = slug === 'new-arrivals';
      const isAll = slug === 'all';

      let categoryData = null;
      if (CATEGORY_STRUCTURE[slug]) {
        categoryData = {
          name: CATEGORY_STRUCTURE[slug].label,
          slug: slug,
          sub_categories: CATEGORY_STRUCTURE[slug].sub
        };
      }

      const requests = [
        isNewArrivals
          ? Promise.resolve({ data: { name: 'New Arrivals', sub_categories: [] } })
          : isAll
          ? Promise.resolve({ data: { name: 'Latest Collection', sub_categories: [] } })
          : api.get(`/categories/${slug}`).catch(() => ({ data: categoryData })), // Fallback to hardcoded if API fails
        api.get(`/products`, {
          params: isNewArrivals
            ? { is_new: true, is_upcoming: false, include_out_of_stock: true }
            : isAll
            ? { is_upcoming: false, include_out_of_stock: true }
            : { category: slug, is_upcoming: false, include_out_of_stock: true }
        })
      ];

      const [categoryRes, productsRes] = await Promise.all(requests);

      // If API returned null/empty but we have hardcoded data, use it
      const finalCategory = categoryRes.data || categoryData;

      if (!finalCategory) {
        throw new Error('Category not found');
      }


      // Override sub-categories with data from actual products if available
      const dynamicSubs = [...new Set(productsRes.data.map(p => p.sub_category).filter(Boolean))];

      if (dynamicSubs.length > 0) {
        finalCategory.sub_categories = dynamicSubs.sort();
        setCategory({ ...finalCategory, sub_categories: dynamicSubs.sort() });
      } else if (CATEGORY_STRUCTURE[slug]) {
        finalCategory.sub_categories = CATEGORY_STRUCTURE[slug].sub;
        setCategory({ ...finalCategory, sub_categories: CATEGORY_STRUCTURE[slug].sub });
      } else {
        // If not in structure (new/custom category), use what came from API
        setCategory(finalCategory);
      }

      setProducts(productsRes.data.filter(p => p.price > 0 && p.images && p.images.length > 0));

      if (isAuthenticated()) {
        fetchCartCount();
        fetchNotifyRegistrations();
      }
    } catch (error) {
      toast.error('Failed to load category');
    } finally {
      setLoading(false);
    }
  };

  const fetchCartCount = async () => {
    try {
      const cartRes = await api.get('/cart');
      setCartCount(cartRes.data.items?.length || 0);
    } catch (e) { console.error(e); }
  };

  const fetchNotifyRegistrations = async () => {
    try {
      const res = await api.get('/products/notify-me/my-registrations');
      setNotifiedProducts(new Set(res.data));
    } catch (e) { /* non-critical */ }
  };

  const handleNotifyMe = async (e, productId) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isAuthenticated()) {
      toast.error('Please login to use Notify Me');
      return;
    }
    setNotifyLoading(productId);
    try {
      const res = await api.post(`/products/${productId}/notify-me`);
      setNotifiedProducts(prev => {
        const next = new Set(prev);
        if (res.data.registered) next.add(productId);
        else next.delete(productId);
        return next;
      });
      toast.success(res.data.registered ? "You'll be notified when it's back!" : 'Notification removed');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update notification');
    } finally {
      setNotifyLoading(null);
    }
  };

  const handleQuickAdd = async (e, product) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isAuthenticated()) {
      toast.error('Please login to add items');
      return;
    }

    const moq = getMOQ(product);
    const colorToAdd = 'Assorted';

    try {
      await api.post('/cart/add', {
        product_id: product.id,
        quantity: moq,
        color: colorToAdd,
        price: product.price
      });
      toast.success(`Added ${product.name} × ${moq} to cart`);
      fetchCartCount();
      window.dispatchEvent(new Event('openCart'));
    } catch (err) {
      toast.error('Failed to add to cart');
    }
  };

  // Filtering & Sorting Logic
  const filteredAndSortedProducts = () => {
    let result = [...products];

    // 1. Availability Filter
    if (inStockOnly) {
      result = result.filter(p => p.stock > 0);
    }

    // 2. Subcategory Filter
    if (selectedSubCategory !== 'all') {
      result = result.filter(p => p.sub_category === selectedSubCategory);
    }

    // 3. Price Filter
    if (priceRange === 'under-500') result = result.filter(p => p.price < 500);
    if (priceRange === '500-1000') result = result.filter(p => p.price >= 500 && p.price <= 1000);
    if (priceRange === 'above-1000') result = result.filter(p => p.price > 1000);

    // 4. Sorting
    if (sortBy === 'price-low') result.sort((a, b) => a.price - b.price);
    if (sortBy === 'price-high') result.sort((a, b) => b.price - a.price);
    // For newest, assuming API returns mostly sorted.

    return result;
  };

  const processedProducts = filteredAndSortedProducts();

  if (loading) {
    return (
      <div className="min-h-screen bg-neutral-50 dark:bg-black flex flex-col">
        <Navbar cartCount={cartCount} />
        <div className="flex-1 flex items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-neutral-900 dark:border-white"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FDFDFD] dark:bg-black transition-colors duration-300 font-['Outfit']">
      <Navbar cartCount={cartCount} />

      <main className="max-w-[1440px] mx-auto min-h-[80vh] pt-20 md:pt-28">
        {/* Mobile Header Image/Banner (Optional - keeping simple for now) */}

        {/* Filter Bar - Mobile Sticky */}
        <div className="sticky top-[60px] z-30 bg-white/95 dark:bg-black/95 backdrop-blur-md border-b border-neutral-100 dark:border-neutral-900 md:hidden">
          {/* Row 1: Filter | Count | View toggle */}
          <div className="px-4 py-3 flex items-center justify-between">
            <button
              onClick={() => setFilterOpen(true)}
              className="flex items-center gap-2 text-neutral-800 dark:text-white"
            >
              <Filter className="w-5 h-5" />
              <span className="text-sm font-medium uppercase tracking-wide">Filter</span>
              {activeFilterCount > 0 && (
                <span className="bg-red-600 text-white text-[9px] font-black rounded-full w-4 h-4 flex items-center justify-center leading-none">{activeFilterCount}</span>
              )}
            </button>

            <span className="text-xs font-medium text-neutral-500">{processedProducts.length} products</span>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-colors ${viewMode === 'grid' ? 'text-neutral-900 dark:text-white bg-neutral-100 dark:bg-neutral-800' : 'text-neutral-300 dark:text-neutral-600'}`}
              >
                <Grid2X2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg transition-colors ${viewMode === 'list' ? 'text-neutral-900 dark:text-white bg-neutral-100 dark:bg-neutral-800' : 'text-neutral-300 dark:text-neutral-600'}`}
              >
                <LayoutList className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Row 2: Quick filter chips */}
          <div className="px-4 pb-3 flex items-center gap-2 overflow-x-auto scrollbar-hide">
            <button
              onClick={() => setInStockOnly(v => !v)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all ${
                inStockOnly
                  ? 'bg-green-600 text-white border-green-600'
                  : 'bg-transparent text-neutral-500 border-neutral-300 dark:border-neutral-700 dark:text-neutral-400'
              }`}
            >
              Available Stock
            </button>
            {priceRange !== 'all' && (
              <button
                onClick={() => setPriceRange('all')}
                className="flex-shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold border bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 flex items-center gap-1"
              >
                {priceRange === 'under-500' ? 'Under ₹500' : priceRange === '500-1000' ? '₹500–₹1K' : 'Above ₹1K'}
                <X className="w-3 h-3" />
              </button>
            )}
            {selectedSubCategory !== 'all' && (
              <button
                onClick={() => setSelectedSubCategory('all')}
                className="flex-shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold border bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 flex items-center gap-1"
              >
                {selectedSubCategory}
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Desktop Header & Filters */}
        <div className="hidden md:block px-6 lg:px-12 mb-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              <nav className="flex mb-2 text-sm font-medium text-neutral-400 gap-2">
                <Link to="/" className="hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors">Home</Link>
                <span>/</span>
                <span className="text-neutral-900 dark:text-white font-bold">{category?.name}</span>
              </nav>
              <h1 className="text-4xl lg:text-5xl font-black uppercase text-neutral-900 dark:text-white">
                {category?.name}
              </h1>
            </div>

            <div className="flex items-center gap-4">
              {/* Custom Sort Dropdown */}
              <div className="relative">
                <button
                  onClick={() => setSortOpen(v => !v)}
                  className="flex items-center gap-2 border border-neutral-200 dark:border-neutral-700 rounded-xl px-4 py-2.5 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white hover:border-neutral-400 dark:hover:border-neutral-500 transition-all"
                >
                  <span className="text-xs text-neutral-400 font-bold uppercase tracking-widest">Sort:</span>
                  <span className="text-sm font-black">{activeSortLabel}</span>
                  <svg className={`w-4 h-4 text-neutral-400 transition-transform duration-200 ${sortOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                </button>

                {sortOpen && (
                  <>
                    {/* Backdrop to close */}
                    <div className="fixed inset-0 z-10" onClick={() => setSortOpen(false)} />
                    {/* Options list */}
                    <div className="absolute right-0 mt-2 w-52 bg-white dark:bg-neutral-900 border border-neutral-100 dark:border-neutral-700 rounded-2xl shadow-2xl z-20 overflow-hidden">
                      {SORT_OPTIONS.map(opt => (
                        <button
                          key={opt.value}
                          onClick={() => { setSortBy(opt.value); setSortOpen(false); }}
                          className={`w-full text-left px-5 py-3.5 text-sm font-bold transition-colors ${sortBy === opt.value
                            ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                            : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                            }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Sub Categories Desktop */}
          {category?.sub_categories && category.sub_categories.length > 0 && (
            <div className="flex gap-3 overflow-x-auto pb-2 mt-6 scrollbar-hide">
              <button
                onClick={() => setSelectedSubCategory('all')}
                className={`px-6 py-2 rounded-full text-xs font-bold uppercase tracking-widest transition-all whitespace-nowrap border ${selectedSubCategory === 'all'
                  ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 dark:border-white'
                  : 'bg-transparent text-neutral-500 border-neutral-200 hover:border-neutral-900 dark:border-neutral-800 dark:text-neutral-400 dark:hover:border-neutral-600'
                  }`}
              >
                All
              </button>
              {category.sub_categories.map((subCat) => (
                <button
                  key={subCat}
                  onClick={() => setSelectedSubCategory(subCat)}
                  className={`px-6 py-2 rounded-full text-xs font-bold uppercase tracking-widest transition-all whitespace-nowrap border ${selectedSubCategory === subCat
                    ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 dark:border-white'
                    : 'bg-transparent text-neutral-500 border-neutral-200 hover:border-neutral-900 dark:border-neutral-800 dark:text-neutral-400 dark:hover:border-neutral-600'
                    }`}
                >
                  {subCat}
                </button>
              ))}
            </div>
          )}

          {/* Price Filter Pills - Desktop */}
          <div className="flex items-center gap-2 mt-4 flex-wrap">
            <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest mr-1">Price:</span>
            {[
              { label: 'All', value: 'all' },
              { label: 'Under ₹500', value: 'under-500' },
              { label: '₹500 – ₹1,000', value: '500-1000' },
              { label: 'Above ₹1,000', value: 'above-1000' },
            ].map(opt => (
              <button
                key={opt.value}
                onClick={() => setPriceRange(opt.value)}
                className={`px-4 py-1.5 rounded-full text-xs font-bold border transition-all whitespace-nowrap ${
                  priceRange === opt.value
                    ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 dark:border-white'
                    : 'bg-transparent text-neutral-500 border-neutral-200 hover:border-neutral-900 dark:border-neutral-800 dark:text-neutral-400 dark:hover:border-neutral-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
            {priceRange !== 'all' && (
              <button
                onClick={() => setPriceRange('all')}
                className="text-xs font-bold text-red-500 hover:text-red-700 underline ml-1"
              >
                Clear
              </button>
            )}

            <span className="text-neutral-200 dark:text-neutral-700 mx-1">|</span>
            <button
              onClick={() => setInStockOnly(v => !v)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold border transition-all whitespace-nowrap ${
                inStockOnly
                  ? 'bg-green-600 text-white border-green-600'
                  : 'bg-transparent text-neutral-500 border-neutral-200 hover:border-green-600 hover:text-green-600 dark:border-neutral-800 dark:text-neutral-400 dark:hover:border-green-500 dark:hover:text-green-500'
              }`}
            >
              Available Stock
            </button>
          </div>
        </div>


        {/* Products Grid */}
        <div className="px-2 sm:px-4 md:px-6 lg:px-12 pb-20">
          {processedProducts.length > 0 ? (
            <div className={viewMode === 'list' ? 'flex flex-col gap-3 md:grid md:grid-cols-3 lg:grid-cols-4 md:gap-6 lg:gap-8' : 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 md:gap-6 lg:gap-8'}>
              {processedProducts.map((product) => {
                let discountPercentage = 0;
                if (product.discount_percentage) {
                  discountPercentage = product.discount_percentage;
                } else if (product.discount) {
                  discountPercentage = product.discount;
                } else if (product.mrp > product.price) {
                  const rawDiscount = ((product.mrp - product.price) / product.mrp) * 100;
                  discountPercentage = parseFloat(rawDiscount.toFixed(2));
                }
                const isList = viewMode === 'list';

                return (
                  <Link
                    key={product.id}
                    to={`/product/${product.id}`}
                    state={{ fromCategory: slug, fromSubCategory: selectedSubCategory }}
                    className={`group bg-white dark:bg-[#111] shadow-sm hover:shadow-xl transition-all duration-300 border border-neutral-200 dark:border-neutral-800 ${isList ? 'flex flex-row items-center gap-3 p-2 rounded-2xl md:flex-col md:p-3 md:rounded-[2.2rem]' : 'flex flex-col rounded-[1.5rem] md:rounded-[2.2rem] p-2 md:p-3'}`}
                  >
                    {/* Image */}
                    <div className={`relative bg-white flex items-center justify-center overflow-hidden border border-neutral-100 dark:border-none ${isList ? 'w-28 h-28 shrink-0 rounded-xl md:w-full md:h-auto md:aspect-square md:rounded-[1.5rem]' : 'aspect-square w-full rounded-xl md:rounded-[1.5rem]'}`}>
                      <img
                        src={getImgUrl(product.images[0], 400)}
                        alt={product.name}
                        loading="lazy"
                        className="w-[90%] h-[90%] m-auto object-contain mix-blend-multiply transition-transform duration-700 group-hover:scale-[1.05]"
                        onError={(e) => { e.target.src = 'https://via.placeholder.com/400x400?text=No+Image'; }}
                      />
                      {product.stock === 0 && (
                        <div className="absolute top-2 left-2 bg-neutral-800 dark:bg-neutral-600 text-white text-[10px] font-black px-2 py-0.5 rounded-md uppercase tracking-wide">
                          Out of Stock
                        </div>
                      )}
                      {product.stock > 0 && product.stock < 50 && (
                        <div className="absolute top-2 left-2 bg-orange-500 text-white text-[10px] font-black px-2 py-0.5 rounded-md uppercase tracking-wide">
                          Only {product.stock} left
                        </div>
                      )}
                      {product.stock !== 0 && !isList && (
                        <button
                          onClick={(e) => handleQuickAdd(e, product)}
                          className="absolute bottom-2 right-2 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-full w-10 h-10 flex items-center justify-center shadow-md transition-all duration-200 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:scale-90 md:group-hover:scale-100"
                          title={product.colors && product.colors.length > 1 ? 'Select colour' : `Add ${getMOQ(product)} to cart`}
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      )}
                      {product.stock === 0 && !isList && (
                        <button
                          onClick={(e) => handleNotifyMe(e, product.id)}
                          disabled={notifyLoading === product.id}
                          className={`absolute bottom-2 right-2 rounded-full w-10 h-10 flex items-center justify-center shadow-md transition-all duration-200 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:scale-90 md:group-hover:scale-100 ${notifiedProducts.has(product.id) ? 'bg-amber-500 text-white' : 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'}`}
                        >
                          {notifyLoading === product.id
                            ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            : notifiedProducts.has(product.id) ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />
                          }
                        </button>
                      )}
                    </div>

                    {/* Details */}
                    <div className={`flex-1 flex flex-col justify-center bg-transparent ${isList ? 'py-1 pr-2 md:pt-5 md:pb-2 md:px-3' : 'pt-3.5 md:pt-5 pb-2 px-2 md:px-3'}`}>
                      <p className="text-[10px] font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-[0.2em] mb-0.5">PRIORITY</p>
                      <h3 className={`font-black text-neutral-900 dark:text-white uppercase tracking-tight group-hover:text-red-600 transition-colors leading-snug ${isList ? 'text-sm line-clamp-2 mb-1' : 'text-sm md:text-base line-clamp-2 mb-2'}`}>
                        {product.name}
                      </h3>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-base font-black text-neutral-900 dark:text-white">
                          ₹{Math.round(product.price).toLocaleString()}
                        </span>
                        {product.mrp > product.price && (
                          <span className="text-xs font-medium text-neutral-400 dark:text-neutral-500 line-through">
                            ₹{product.mrp.toLocaleString()}
                          </span>
                        )}
                        {(() => {
                          const discFixed = Number(discountPercentage).toFixed(2);
                          if (discountPercentage > 0 && !['67.75', '67.76', '67.77', '67.78'].includes(discFixed)) {
                            return <span className="text-xs font-black text-red-600">{discFixed.replace(/\.00$/, '')}% OFF</span>;
                          }
                          return null;
                        })()}
                      </div>
                      {isList && product.stock !== 0 && (
                        <button
                          onClick={(e) => handleQuickAdd(e, product)}
                          className="mt-2 self-start bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-full px-3 h-7 flex items-center gap-1 text-[10px] font-black uppercase tracking-wide"
                        >
                          <Plus className="w-3 h-3" /> Add
                        </button>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-32">
              <div className="inline-flex items-center justify-center w-20 h-20 bg-neutral-50 dark:bg-neutral-900 rounded-full mb-4">
                <ShoppingBag className="w-8 h-8 text-neutral-300" />
              </div>
              <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2">No products found</h3>
              <p className="text-neutral-500 mb-6">Try adjusting your filters</p>
              <button
                onClick={() => { setPriceRange('all'); setSortBy('newest'); setSelectedSubCategory('all'); setInStockOnly(false); }}
                className="text-sm font-bold underline"
              >
                Clear all filters
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Filter Sidebar Drawer */}
      <AnimatePresence>
        {filterOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/40 z-40 backdrop-blur-sm"
              onClick={() => setFilterOpen(false)}
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: "tween", duration: 0.3 }}
              className="fixed inset-y-0 right-0 w-[80%] max-w-sm bg-white dark:bg-black z-50 shadow-2xl flex flex-col font-['Outfit']"
            >
              <div className="flex items-center justify-between p-4 border-b border-neutral-100 dark:border-neutral-800">
                <h2 className="text-lg font-black uppercase text-neutral-900 dark:text-white">Filters</h2>
                <button onClick={() => setFilterOpen(false)} className="p-3">
                  <X className="w-6 h-6 text-neutral-500" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-8">
                {/* Sort Section */}
                <div>
                  <h3 className="text-xs font-bold text-neutral-400 uppercase tracking-widest mb-4">Sort By</h3>
                  <div className="space-y-3">
                    {[
                      { label: 'Newest First', value: 'newest' },
                      { label: 'Price: Low to High', value: 'price-low' },
                      { label: 'Price: High to Low', value: 'price-high' }
                    ].map(opt => (
                      <label key={opt.value} className="flex items-center gap-3 cursor-pointer group">
                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${sortBy === opt.value ? 'border-red-600' : 'border-neutral-300 dark:border-neutral-700'
                          }`}>
                          {sortBy === opt.value && <div className="w-2.5 h-2.5 bg-red-600 rounded-full" />}
                        </div>
                        <input
                          type="radio"
                          name="sort"
                          value={opt.value}
                          checked={sortBy === opt.value}
                          onChange={(e) => setSortBy(e.target.value)}
                          className="hidden"
                        />
                        <span className={`text-sm font-medium ${sortBy === opt.value ? 'text-neutral-900 dark:text-white' : 'text-neutral-600 dark:text-neutral-400'
                          }`}>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Price Section */}
                <div>
                  <h3 className="text-xs font-bold text-neutral-400 uppercase tracking-widest mb-4">Price Range</h3>
                  <div className="space-y-3">
                    {[
                      { label: 'All Prices', value: 'all' },
                      { label: 'Under ₹500', value: 'under-500' },
                      { label: '₹500 - ₹1,000', value: '500-1000' },
                      { label: 'Above ₹1,000', value: 'above-1000' }
                    ].map(opt => (
                      <label key={opt.value} className="flex items-center gap-3 cursor-pointer">
                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${priceRange === opt.value ? 'border-red-600' : 'border-neutral-300 dark:border-neutral-700'
                          }`}>
                          {priceRange === opt.value && <div className="w-2.5 h-2.5 bg-red-600 rounded-full" />}
                        </div>
                        <input
                          type="radio"
                          name="price"
                          value={opt.value}
                          checked={priceRange === opt.value}
                          onChange={(e) => setPriceRange(e.target.value)}
                          className="hidden"
                        />
                        <span className={`text-sm font-medium ${priceRange === opt.value ? 'text-neutral-900 dark:text-white' : 'text-neutral-600 dark:text-neutral-400'
                          }`}>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Availability Section */}
                <div>
                  <h3 className="text-xs font-bold text-neutral-400 uppercase tracking-widest mb-4">Availability</h3>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <div
                      onClick={() => setInStockOnly(v => !v)}
                      className={`w-11 h-6 rounded-full relative transition-colors duration-200 ${inStockOnly ? 'bg-green-600' : 'bg-neutral-200 dark:bg-neutral-700'}`}
                    >
                      <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200 ${inStockOnly ? 'translate-x-5' : 'translate-x-0.5'}`} />
                    </div>
                    <span className={`text-sm font-medium ${inStockOnly ? 'text-neutral-900 dark:text-white' : 'text-neutral-600 dark:text-neutral-400'}`}>
                      Available Stock
                    </span>
                  </label>
                </div>

                {/* SubCategory Section */}
                {category?.sub_categories && category.sub_categories.length > 0 && (
                  <div>
                    <h3 className="text-xs font-bold text-neutral-400 uppercase tracking-widest mb-4">Category</h3>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => setSelectedSubCategory('all')}
                        className={`px-4 py-2 rounded-lg text-sm border ${selectedSubCategory === 'all'
                          ? 'border-neutral-900 bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                          : 'border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400'
                          }`}
                      >
                        All
                      </button>
                      {category.sub_categories.map(sub => (
                        <button
                          key={sub}
                          onClick={() => setSelectedSubCategory(sub)}
                          className={`px-4 py-2 rounded-lg text-sm border ${selectedSubCategory === sub
                            ? 'border-neutral-900 bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                            : 'border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400'
                            }`}
                        >
                          {sub}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="p-4 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  onClick={() => setFilterOpen(false)}
                  className="w-full py-4 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-bold uppercase tracking-widest rounded-xl"
                >
                  Show {processedProducts.length} Results
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <Footer />
    </div>
  );
};

export default CategoryPage;
