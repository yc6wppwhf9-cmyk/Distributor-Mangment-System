import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight, Sparkles, TrendingUp, Shield, ChevronLeft, ChevronRight,
  Download, FileText, Globe, Zap, Package, Award, ShoppingBag, X, Gift
} from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import api, { getImgUrl } from '@/utils/api';
import { isAuthenticated } from '../utils/auth';

const HERO_IMAGES = [
  {
    url: "",
    title: "",
    subtitle: "",
    tag: ""
  },
  {
    url: "",
    title: "",
    subtitle: "",
    tag: ""
  },
  {
    url: "",
    title: "",
    subtitle: "",
    tag: ""
  }
];

const FEATURES = [
  { icon: Zap, title: "Swift Fulfilment", desc: "Express distributor processing" },
  { icon: Shield, title: "Quality Assured", desc: "Rigorous testing on every batch" },
  { icon: Globe, title: "Global Designs", desc: "Curated styles for all markets" },
  { icon: Award, title: "Certified Brand", desc: "Industry-leading craftsmanship" }
];

const Landing = () => {
  const navigate = useNavigate();
  const [upcomingProducts, setUpcomingProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [cartCount, setCartCount] = useState(0);
  const [activeTab, setActiveTab] = useState('New Arrivals');
  const [banners, setBanners] = useState([]);
  const [currentHeroIndex, setCurrentHeroIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showOffer, setShowOffer] = useState(false);
  const [touchStart, setTouchStart] = useState(null);
  const [touchEnd, setTouchEnd] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);
  const [activeCategoryIndex, setActiveCategoryIndex] = useState(0);
  const [catFlipIndex, setCatFlipIndex] = useState(0);
  const [catFlipDir, setCatFlipDir] = useState(1); // 1=forward, -1=backward
  const catTouchRef = useRef(null);

  useEffect(() => {
    loadData();
    if (isAuthenticated()) {
      loadCart();
    }

    const offerTimer = setTimeout(() => {
      if (!sessionStorage.getItem('offer_shown')) {
        setShowOffer(false); // Disabled as per user request
        sessionStorage.setItem('offer_shown', 'true');
      }
    }, 3000);

    return () => clearTimeout(offerTimer);
  }, []);

  // Hero Banner Auto-play
  useEffect(() => {
    const timer = setInterval(() => {
      nextHero();
    }, 5000);

    return () => clearInterval(timer);
  }, [banners.length, currentHeroIndex]);

  const [newArrivals, setNewArrivals] = useState([]);
  const [bestSellers, setBestSellers] = useState([]);

  const loadData = async () => {
    try {
      // Use individual try/catches or handle mapped promises to ensure one failure doesn't break everything
      const results = await Promise.allSettled([
        api.get('/products?is_featured=true&is_upcoming=false'),
        api.get('/categories'),
        api.get('/products?is_new=true&is_upcoming=false'),
        api.get('/products?is_upcoming=true'),
        api.get('/banners')
      ]);

      const [featRes, catRes, newRes, upcRes, banRes] = results.map(r => r.status === 'fulfilled' ? r.value : { data: [] });

      setBestSellers(Array.isArray(featRes.data) 
        ? featRes.data.filter(p => p.price > 0 && p.images && p.images.length > 0).slice(0, 8) 
        : []);
      setCategories([
        { name: 'Backpack', slug: 'backpacks' },
        { name: 'Travelling Bag', slug: 'travelling-bag' },
        { name: 'Accessories', slug: 'accessories' }
      ]);
      const arrivals = Array.isArray(newRes.data) 
        ? newRes.data.filter(p => p.price > 0 && p.images && p.images.length > 0).slice(0, 8) 
        : [];
      setNewArrivals(arrivals);

      // Default to Bestseller if no new arrivals
      if (arrivals.length === 0) {
        setActiveTab('Bestseller');
      }

      setUpcomingProducts(Array.isArray(upcRes.data) 
        ? upcRes.data.filter(p => p.images && p.images.length > 0).slice(0, 4) 
        : []);
      setBanners(Array.isArray(banRes.data) ? banRes.data : []);
    } catch (error) {
      console.error('Failed to load data:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadCart = async () => {
    try {
      const response = await api.get('/cart');
      setCartCount(response.data.items?.length || 0);
    } catch (error) {
      console.error('Failed to load cart:', error);
    }
  };

  const nextHero = () => {
    const activeBanners = banners.length > 0 ? banners : HERO_IMAGES;
    setCurrentHeroIndex((prev) => (prev + 1) % activeBanners.length);
  };
  const prevHero = () => {
    const activeBanners = banners.length > 0 ? banners : HERO_IMAGES;
    setCurrentHeroIndex((prev) => (prev - 1 + activeBanners.length) % activeBanners.length);
  };

  const handleTouchStart = (e) => {
    setTouchStart(e.targetTouches[0].clientX);
  };

  const handleTouchMove = (e) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const handleTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > 50;
    const isRightSwipe = distance < -50;

    if (isLeftSwipe) {
      nextHero();
    } else if (isRightSwipe) {
      prevHero();
    }
    setTouchStart(null);
    setTouchEnd(null);
  };

  const handleCategoryScroll = (e) => {
    const scrollLeft = e.target.scrollLeft;
    const width = e.target.offsetWidth;
    const index = Math.round(scrollLeft / width);
    setActiveCategoryIndex(index);
  };

  const handleCategoryVerticalScroll = (e) => {
    const scrollTop = e.target.scrollTop;
    const height = e.target.offsetHeight;
    const index = Math.round(scrollTop / height);
    setActiveCategoryIndex(index);
  };

  const goNextCat = (total) => {
    if (catFlipIndex < total - 1) { setCatFlipDir(1); setCatFlipIndex(i => i + 1); }
  };
  const goPrevCat = () => {
    if (catFlipIndex > 0) { setCatFlipDir(-1); setCatFlipIndex(i => i - 1); }
  };
  const handleCatTouchStart = (e) => { catTouchRef.current = e.touches[0].clientX; };
  const handleCatTouchEnd = (e, total) => {
    if (catTouchRef.current === null) return;
    const diff = catTouchRef.current - e.changedTouches[0].clientX;
    if (diff > 40) goNextCat(total);   // swipe left  → next
    else if (diff < -40) goPrevCat();        // swipe right → prev
    catTouchRef.current = null;
  };

  const activeBanners = banners.length > 0 ? banners : HERO_IMAGES;
  const safeHeroIndex = currentHeroIndex % activeBanners.length;
  const currentBanner = activeBanners[safeHeroIndex] || activeBanners[0] || { url: '', title: '', subtitle: '', tag: '' };

  // Determine available tabs based on data
  const availableTabs = [];
  if (bestSellers.length > 0) availableTabs.push('Bestseller');
  if (newArrivals.length > 0) availableTabs.push('New Arrivals');

  // Preload Hero Images to prevent flickering
  useEffect(() => {
    const activeBanners = banners.length > 0 ? banners : HERO_IMAGES;
    activeBanners.forEach(banner => {
      if (banner.url) {
        const img = new Image();
        img.src = banner.url;
      }
    });
  }, [banners]);

  return (
    <div className="min-h-screen bg-white dark:bg-black font-['Outfit'] overflow-x-hidden">
      <Navbar cartCount={cartCount} />

      <section
        className="relative pt-14 lg:pt-16 w-full bg-black overflow-hidden touch-pan-y"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div className="relative w-full overflow-hidden"
          style={{ height: 'auto', minHeight: '200px' }}>
          {/* Transparent spacer to maintain aspect ratio based on active image */}
          <img
            src={currentBanner.url}
            alt=""
            className="w-full h-auto opacity-0 pointer-events-none"
          />

          <AnimatePresence initial={false}>
            <motion.div
              key={currentHeroIndex}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.7, ease: "easeInOut" }}
              className="absolute inset-0 w-full h-full"
            >
              <img
                src={currentBanner.url}
                alt={currentBanner.title || 'Priority Banner'}
                className="w-full h-full object-contain md:object-cover block opacity-100"
              />

              {/* Soft bottom overlay for dots visibility */}
              <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/60 to-transparent pointer-events-none" />
            </motion.div>
          </AnimatePresence>

          {/* Navigation Arrows */}
          <button
            onClick={prevHero}
            className="absolute left-2 md:left-8 top-1/2 -translate-y-1/2 p-3 md:p-4 rounded-full bg-black/10 hover:bg-black/40 backdrop-blur-sm text-white transition-all z-20"
            aria-label="Previous Slide"
          >
            <ChevronLeft className="w-5 h-5 md:w-8 md:h-8" />
          </button>
          <button
            onClick={nextHero}
            className="absolute right-2 md:right-8 top-1/2 -translate-y-1/2 p-3 md:p-4 rounded-full bg-black/10 hover:bg-black/40 backdrop-blur-sm text-white transition-all z-20"
            aria-label="Next Slide"
          >
            <ChevronRight className="w-5 h-5 md:w-8 md:h-8" />
          </button>

          {/* Pagination Dots */}
          <div className="absolute bottom-4 md:bottom-8 left-1/2 -translate-x-1/2 flex gap-1.5 md:gap-2 z-20">
            {activeBanners.map((_, i) => (
              <button
                key={i}
                onClick={() => setCurrentHeroIndex(i)}
                className={`h-1 md:h-1.5 transition-all duration-300 rounded-full ${i === safeHeroIndex ? 'w-8 md:w-12 bg-red-600' : 'w-3 md:w-5 bg-white/30 hover:bg-white/50'}`}
              />
            ))}
          </div>
        </div>

        {/* Dynamic Text Overlay (Optional) - Only if specifically provided in data */}
        {(currentBanner.title || currentBanner.subtitle) && (
          <div className="absolute inset-0 flex items-center pt-20 pointer-events-none">
            <div className="max-w-[1440px] mx-auto px-6 md:px-12 w-full">
              <div className="max-w-4xl pointer-events-auto">
                <motion.div
                  key={`text-${currentHeroIndex}`}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.3, duration: 0.6 }}
                >
                  {currentBanner.tag && (
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-8 h-px bg-red-600" />
                      <span className="text-red-500 font-bold uppercase tracking-[0.3em] text-xs">
                        {currentBanner.tag}
                      </span>
                    </div>
                  )}
                  <h1 className="text-3xl md:text-7xl lg:text-8xl font-black tracking-tight text-white mb-4 drop-shadow-2xl">
                    {currentBanner.title}
                  </h1>
                  <p className="text-base md:text-2xl text-white font-medium drop-shadow-lg max-w-2xl">
                    {currentBanner.subtitle}
                  </p>
                </motion.div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Loading Component for Product Section */}
      {loading && (
        <div className="py-24 flex flex-col items-center justify-center bg-white dark:bg-black">
          <div className="w-12 h-12 border-4 border-neutral-200 border-t-red-600 rounded-full animate-spin mb-4"></div>
          <p className="text-neutral-400 font-medium uppercase tracking-widest text-xs">Loading Collections...</p>
        </div>
      )}

      {/* Product Selection Tabs (Responsive) */}
      {!loading && availableTabs.length > 0 && (
        <div className="border-b border-neutral-100 dark:border-neutral-900 bg-white dark:bg-black z-30">
          <div className="flex justify-center h-14 md:h-20 relative max-w-xl mx-auto">
            {availableTabs.map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`flex-1 h-full text-xs md:text-sm font-black uppercase tracking-[0.2em] transition-all duration-300 relative ${activeTab === tab ? 'text-black dark:text-white shadow-sm' : 'text-neutral-300 dark:text-neutral-700'}`}
              >
                {tab}
                {activeTab === tab && (
                  <motion.div
                    layoutId="activeTab"
                    className="absolute bottom-0 left-0 right-0 h-1 bg-red-600"
                  />
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Category Selection Tabs - Large Hero on Category Basis (VIP Style) */}
      {availableTabs.length > 0 && (
        <section className="py-6 md:py-10 bg-white dark:bg-black">
          <div className="max-w-[1440px] mx-auto px-4 md:px-6">

            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-8">
              {(activeTab === 'New Arrivals' ? newArrivals : bestSellers).map((p) => (
                <Link
                  key={p.id}
                  to={`/product/${p.id}`}
                  className="group flex flex-col bg-white dark:bg-[#111] rounded-[2rem] md:rounded-[2.5rem] p-2 md:p-3 shadow-sm hover:shadow-xl transition-all duration-500 overflow-hidden border border-neutral-200 dark:border-neutral-800"
                >
                  <div className="relative aspect-[4/5] md:aspect-square bg-white rounded-[1.5rem] md:rounded-[2rem] flex items-center justify-center border border-neutral-100 dark:border-none overflow-hidden transition-all">
                    <img src={getImgUrl(p.images && p.images[0])} alt={p.name} className="w-[90%] h-[90%] m-auto object-contain mix-blend-multiply group-hover:scale-110 transition-transform duration-500" />

                    {/* Subtle Extra Discount Pill */}
                    {p.special_discount > 0 && (
                      <div className="absolute top-4 left-4 z-10">
                        <motion.div
                          initial={{ x: -10, opacity: 0 }}
                          animate={{ x: 0, opacity: 1 }}
                          className="bg-red-600 text-white text-xs font-black px-3 py-1 rounded-full shadow-lg uppercase tracking-wider"
                        >
                          +{p.special_discount}% Extra
                        </motion.div>
                      </div>
                    )}

                    {/* Shopping Bag Icon - Bottom Right */}
                    <div className="absolute bottom-3 right-3 w-10 h-10 bg-slate-900 border-none text-white rounded-full flex items-center justify-center shadow-lg group-hover:bg-red-600 transition-all">
                      <ShoppingBag className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="pt-4 md:pt-5 pb-2 px-2 md:px-3 flex-1 flex flex-col justify-end bg-transparent">
                    <h3 className="text-[12px] md:text-lg font-black text-slate-900 dark:text-white uppercase tracking-tight mb-1 truncate leading-tight">{/^priority\b/i.test((p.name || '').trim()) ? p.name : `PRIORITY ${p.name}`}</h3>
                    <div className="flex items-center gap-2 mt-auto">
                      <span className="text-[14px] md:text-xl font-black text-slate-900 dark:text-white">₹{Math.round(p.price).toLocaleString()}</span>
                      {p.mrp > p.price && (
                        <div className="flex flex-col">
                          <span className="text-[10px] md:text-sm font-bold text-slate-400 dark:text-slate-500 line-through">₹{p.mrp.toLocaleString()}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Upcoming Launches Section - High Impact VIP Design */}
      {upcomingProducts.length > 0 && (
        <section className="py-20 md:py-32 bg-[#0A0A0B] relative overflow-hidden">
          {/* Ambient Background Elements */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-full bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-red-900/10 via-transparent to-transparent opacity-50" />

          <div className="max-w-[1440px] mx-auto px-4 md:px-6 relative z-10">
            <div className="flex flex-col md:flex-row items-end justify-between mb-16 gap-8">
              <div className="max-w-2xl">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-12 h-px bg-red-600" />
                  <span className="text-red-500 font-black uppercase tracking-[0.4em] text-xs">Exclusive Preview</span>
                </div>
                <h2 className="text-5xl md:text-8xl font-black text-white uppercase tracking-tighter leading-[0.9] mb-6">
                  Upcoming<br /><span className="text-transparent bg-clip-text bg-gradient-to-r from-red-600 to-orange-500">Launches</span>
                </h2>
                <p className="text-slate-400 font-medium max-w-md text-sm md:text-lg leading-relaxed">
                  Engineered for the next generation of travel. These limited edition designs will be available for exclusive collection starting next month.
                </p>
              </div>
              <div className="hidden md:block">
                <div className="p-6 rounded-[2rem] border border-white/5 bg-white/5 backdrop-blur-xl">
                  <p className="text-white font-black text-2xl mb-1">MAR 2026</p>
                  <p className="text-slate-500 text-xs font-bold uppercase tracking-widest">Expected Release</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-8">
              {upcomingProducts.map((p, idx) => (
                <motion.div
                  key={p.id}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.1 }}
                  onClick={() => navigate(`/product/${p.id}`)}
                  className="group cursor-pointer"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden bg-white border border-neutral-100 dark:border-none mb-6 shadow-sm group-hover:shadow-xl transition-all flex items-center justify-center">
                    <img
                      src={getImgUrl(p.images && p.images[0])}
                      alt={p.name}
                      className="w-[90%] h-[90%] object-contain mix-blend-multiply group-hover:scale-[1.05] transition-transform duration-1000"
                    />
                    <div className="absolute inset-0 bg-black/5 dark:bg-black/20 group-hover:bg-transparent transition-colors duration-500 pointer-events-none" />
                  </div>

                  <div className="text-center px-2">
                    <h3 className="text-xl md:text-2xl font-black text-white uppercase tracking-tighter leading-tight mb-3">
                      {p.name}
                    </h3>
                    <button className="text-xs font-bold text-slate-400 uppercase tracking-widest group-hover:text-red-500 transition-colors">
                      View Details
                    </button>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Image Preview Modal */}
      <AnimatePresence>
        {previewImage && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/90 backdrop-blur-xl" onClick={() => setPreviewImage(null)}>
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="relative max-w-4xl max-h-[90vh] w-full"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setPreviewImage(null)}
                className="absolute -top-12 right-0 text-white p-2 hover:bg-white/10 rounded-full"
              >
                <X className="w-8 h-8" />
              </button>
              <img src={previewImage} alt="Preview" className="w-full h-full object-contain rounded-2xl shadow-2xl" />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Shop By Category Section */}
      {!loading && categories.length > 0 && (
        <section className="py-8 lg:py-20 bg-white dark:bg-black">
          <div className="max-w-[1440px] mx-auto px-4 md:px-8">
            <div className="text-center mb-8 lg:mb-16 relative">
              <h2 className="text-2xl md:text-4xl lg:text-5xl font-black text-slate-900 dark:text-white uppercase tracking-tight mb-4">
                Shop By Category
              </h2>
              <div className="w-12 lg:w-16 h-1 bg-red-600 mx-auto" />
            </div>

            {/* ── Mobile & Tablet: Deck-of-cards stack ── */}
            <div className="lg:hidden px-6 md:px-20">
              {(() => {
                const catImgMap = {
                  'backpacks': '/Category/Backpack.png',
                  'travelling-bag': '/Category/Travelling Bag.png',
                  'accessories': '/Category/Accessories.png?v=2',
                };
                const total = categories.length;
                return (
                  <div
                    className="select-none"
                    onTouchStart={handleCatTouchStart}
                    onTouchEnd={(e) => handleCatTouchEnd(e, total)}
                  >
                    {/* Card stack — rendered back-to-front */}
                    <div className="relative" style={{ paddingRight: '28px' }}>
                      {/* Cards behind (offset to the right, darker, smaller) */}
                      {[2, 1].map((offset) => {
                        const idx = catFlipIndex + offset;
                        if (idx >= total) return null;
                        return (
                          <div
                            key={`behind-${offset}`}
                            className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none"
                            style={{
                              transform: `translateX(${offset * 14}px) scale(${1 - offset * 0.03})`,
                              transformOrigin: 'left center',
                              filter: `brightness(${0.55 - offset * 0.12})`,
                              zIndex: 10 - offset,
                              borderRadius: '1rem',
                            }}
                          >
                            <div className="relative w-full" style={{ paddingBottom: '133%' }}>
                              <img
                                src={catImgMap[categories[idx]?.slug] || ''}
                                alt=""
                                className="absolute inset-0 w-full h-full object-contain bg-[#f3f4f6] dark:bg-neutral-900"
                              />
                            </div>
                          </div>
                        );
                      })}

                      {/* Active card (on top) */}
                      <div style={{ position: 'relative', zIndex: 20 }}>
                        <AnimatePresence mode="wait" custom={catFlipDir}>
                          <motion.div
                            key={catFlipIndex}
                            custom={catFlipDir}
                            initial={{ x: catFlipDir * 160, opacity: 0, scale: 0.95 }}
                            animate={{ x: 0, opacity: 1, scale: 1 }}
                            exit={{ x: catFlipDir * -160, opacity: 0, scale: 0.95 }}
                            transition={{ duration: 0.28, ease: 'easeInOut' }}
                            className="w-full rounded-2xl md:rounded-3xl overflow-hidden shadow-2xl"
                          >
                            <Link to={`/category/${categories[catFlipIndex]?.slug}`} className="block w-full">
                              <div className="relative w-full" style={{ paddingBottom: '133%' }}>
                                <img
                                  src={catImgMap[categories[catFlipIndex]?.slug] || ''}
                                  alt={categories[catFlipIndex]?.name}
                                  className="absolute inset-0 w-full h-full object-contain bg-[#f3f4f6] dark:bg-neutral-900"
                                />
                              </div>
                            </Link>
                          </motion.div>
                        </AnimatePresence>
                      </div>
                    </div>

                    {/* Navigation */}
                    <div className="flex justify-between items-center mt-6 px-1">
                      <button onClick={goPrevCat} disabled={catFlipIndex === 0} className="p-3 text-neutral-400 dark:text-neutral-600 disabled:opacity-30 transition-opacity">
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <div className="flex gap-2">
                        {categories.map((_, i) => (
                          <div key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === catFlipIndex ? 'w-6 bg-red-600' : 'w-1.5 bg-neutral-200 dark:bg-neutral-800'}`} />
                        ))}
                      </div>
                      <button onClick={() => goNextCat(total)} disabled={catFlipIndex === total - 1} className="p-3 text-neutral-400 dark:text-neutral-600 disabled:opacity-30 transition-opacity">
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* ── Desktop: 3-column grid ── */}
            <div className="hidden lg:grid grid-cols-3 gap-8 lg:gap-12">
              {categories.map((cat, i) => {
                const catImgMap = {
                  'backpacks': '/Category/Backpack.png',
                  'travelling-bag': '/Category/Travelling Bag.png',
                  'accessories': '/Category/Accessories.png?v=2',
                };
                return (
                  <Link
                    key={i}
                    to={`/category/${cat.slug}`}
                    className="group block relative aspect-[3/4] overflow-hidden rounded-2xl shadow-md hover:shadow-xl transition-all duration-300"
                  >
                    <img
                      src={catImgMap[cat.slug] || cat.image || ''}
                      alt={cat.name}
                      className="w-full h-full object-cover object-center transform group-hover:scale-110 transition-transform duration-700"
                    />
                    {/* Subtle bottom hover bar */}
                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-red-600 scale-x-0 group-hover:scale-x-100 transition-transform duration-300 origin-left" />
                  </Link>
                );
              })}
            </div>

          </div>
        </section>
      )}


      {/* Feature Grids */}


      <Footer />
      {/* Premium Discount Pop (Modal) */}
      <AnimatePresence>
        {showOffer && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowOffer(false)}
              className="absolute inset-0 bg-slate-950/60 backdrop-blur-md"
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 40 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 40 }}
              className="relative bg-white rounded-[40px] shadow-2xl max-w-2xl w-full overflow-hidden"
            >
              <div className="absolute top-6 right-6 z-10">
                <button
                  onClick={() => setShowOffer(false)}
                  className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:bg-slate-900 hover:text-white transition-all transform hover:rotate-90"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              <div className="flex flex-col md:flex-row h-[500px]">
                <div className="md:w-5/12 bg-slate-950 relative overflow-hidden flex items-center justify-center p-8">
                  <div className="absolute inset-0 opacity-40">
                    <img src="https://customer-assets.emergentagent.com/job_distrib-connect-3/artifacts/105y1atr_hero-1.png" className="w-full h-full object-cover" alt="" />
                  </div>
                  <div className="relative z-10 text-center">
                    <div className="w-20 h-20 bg-red-600 rounded-3xl mx-auto flex items-center justify-center shadow-xl mb-4 rotate-12 group-hover:rotate-0 transition-transform">
                      <Gift className="w-10 h-10 text-white" />
                    </div>
                    <span className="text-white font-black text-2xl uppercase tracking-tighter">B2B Special</span>
                  </div>
                </div>

                <div className="md:w-7/12 p-8 md:p-14 text-center md:text-left flex flex-col justify-center bg-white dark:bg-slate-900">
                  <span className="text-red-600 font-black text-xs uppercase tracking-[0.4em] block mb-4">Limited Launch Offer</span>
                  <h2 className="text-5xl md:text-7xl font-black text-slate-900 dark:text-white uppercase tracking-tighter leading-none mb-6">
                    FLAT <span className="text-red-600">60%</span> OFF
                  </h2>
                  <p className="text-slate-500 dark:text-slate-400 font-medium text-lg leading-relaxed mb-10">
                    Get exclusive distributor pricing and priority fulfillment on all bulk orders.
                  </p>
                  <div className="flex flex-col gap-4">
                    <Link
                      to="/login"
                      onClick={() => setShowOffer(false)}
                      className="w-full py-5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-2xl font-black uppercase tracking-[0.2em] text-center shadow-2xl shadow-slate-900/40 dark:shadow-none hover:bg-red-600 dark:hover:bg-red-400 transition-all hover:-translate-y-1"
                    >
                      Login to Claim
                    </Link>
                    <button
                      onClick={() => setShowOffer(false)}
                      className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest hover:text-slate-900 dark:hover:text-white transition-colors"
                    >
                      Maybe Later
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Landing;
