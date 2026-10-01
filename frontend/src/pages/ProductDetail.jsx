import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { ShoppingCart, Package, Truck, ChevronLeft, ChevronRight, Box, Ruler, Layers, Monitor, Droplets, ArrowUpCircle, Share2, Mic, Send, MessageSquare, Maximize2, X, Lock, Bell, BellOff } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import api, { getImgUrl } from '@/utils/api';
import { isAuthenticated } from '../utils/auth';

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

const formatColorName = (name) => {
  if (!name) return "";
  const key = name.toUpperCase().trim();
  return COLOR_MAP[key] || name;
};

const COLOR_HEX_MAP = {
  'PINK': '#F472B6', 'TURQUOISE BLUE': '#2DD4BF', 'RED': '#EF4444', 'DARK GREY': '#545454',
  'NAVY BLUE': '#032A6D', 'ROYAL BLUE': '#1D4ED8', 'YELLOW': '#FACC15', 'BLACK': '#000000',
  'DARK GREEN': '#004D13', 'MINT GREEN': '#6EE7B7', 'LIGHT PINK': '#FBCFE8', 'LAVENDER': '#A78BFA',
  'BEIGE': '#F5F5DC', 'ARCTIC BLUE': '#93C5FD', 'SKY BLUE': '#7DD3FC', 'AIRPORT BLUE': '#60A5FA',
  'BLUSH PINK': '#F9A8D4', 'NEON ORANGE': '#FF5F1F', 'NEON GREEN': '#39FF14', 'LIGHT GREY': '#D1D5DB',
  'FUTURE DUSK': '#483D8B', 'PLUM': '#8E4585', 'MAROON': '#800000', 'BROWN': '#A52A2A',
  'GREY': '#6B7280', 'WHITE': '#FFFFFF', 'OLIVE': '#808000', 'TAN': '#D2B48C', 'ORANGE': '#FB923C',
  'PURPLE': '#7E22CE', 'STANDARD': '#94A3B8', 'CREAM': '#FFFDD0', 'ASH BLUE': '#AABACE'
};

const getColorBackground = (name, fallback) => {
  if (!name) return fallback || '#ccc';
  const cleanName = name.toUpperCase().trim();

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

const MagnifyX = ({ src, alt }) => {
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [lastTouch, setLastTouch] = useState({ x: 0, y: 0 });
  const [lastDist, setLastDist] = useState(0);

  const handleTouchStart = (e) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].pageX - e.touches[1].pageX,
        e.touches[0].pageY - e.touches[1].pageY
      );
      setLastDist(dist);
    } else {
      setLastTouch({ x: e.touches[0].pageX, y: e.touches[0].pageY });
    }
  };

  const handleTouchMove = (e) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].pageX - e.touches[1].pageX,
        e.touches[0].pageY - e.touches[1].pageY
      );
      const delta = dist / lastDist;
      setScale(Math.min(Math.max(1, scale * delta), 5));
      setLastDist(dist);
    } else if (scale > 1) {
      const deltaX = e.touches[0].pageX - lastTouch.x;
      const deltaY = e.touches[0].pageY - lastTouch.y;
      setPosition({ x: position.x + deltaX, y: position.y + deltaY });
      setLastTouch({ x: e.touches[0].pageX, y: e.touches[0].pageY });
    }
  };

  return (
    <div
      className="relative w-full h-full overflow-hidden flex items-center justify-center touch-none"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
    >
      <div
        className="relative transition-transform duration-75"
        style={{
          transform: `translate(${position.x}px, ${position.y}px) scale(${scale})`,
        }}
      >
        <img
          src={src}
          alt={alt}
          className="max-w-full max-h-[80vh] w-auto h-auto object-contain transition-all duration-300"
        />
      </div>
      {scale > 1.1 && (
        <button
          onClick={() => { setScale(1); setPosition({ x: 0, y: 0 }); }}
          className="absolute bottom-10 bg-black/50 text-white px-6 py-2 rounded-full text-xs font-bold backdrop-blur-md"
        >
          Reset Zoom
        </button>
      )}
    </div>
  );
};

const ProductDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { fromCategory, fromSubCategory } = location.state || {};

  const handleBackNavigation = () => {
    if (fromCategory) {
      const url = fromSubCategory && fromSubCategory !== 'all'
        ? `/category/${fromCategory}?sub=${encodeURIComponent(fromSubCategory)}`
        : `/category/${fromCategory}`;
      navigate(url);
    } else {
      navigate(-1);
    }
  };
  const [product, setProduct] = useState(null);
  const [selectedColor, setSelectedColor] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [cartCount, setCartCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [touchStart, setTouchStart] = useState(null);
  const [touchEnd, setTouchEnd] = useState(null);
  const [suggestedProducts, setSuggestedProducts] = useState([]);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const [showZoom, setShowZoom] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);

  const getMinOrderQty = () => {
    if (!product) return 60;
    let moq;
    if (product.moq && product.moq > 1) moq = product.moq;
    else {
      const cat = product.category?.toLowerCase() || '';
      const sub = product.sub_category?.toLowerCase() || '';
      if (cat.includes('laptop') || sub.includes('laptop')) moq = 45;
      else if (cat.includes('luggage') || sub.includes('luggage')) moq = 1;
      else moq = 60;
    }
    // Clearance rule: if remaining stock can't meet the configured MOQ,
    // the only orderable quantity is the entire remaining stock.
    if ((product.stock ?? 0) < moq) return product.stock ?? 0;
    return moq;
  };

  const minOrderQty = product ? getMinOrderQty() : 60;

  const [isAdded, setIsAdded] = useState(false);
  const [isNotified, setIsNotified] = useState(false);
  const [notifyLoading, setNotifyLoading] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);

  const startListening = () => {
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.lang = 'en-US';
      recognition.interimResults = false;

      recognition.onstart = () => setIsListening(true);

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        setFeedbackText((prev) => (prev ? prev + ' ' : '') + transcript);
      };

      recognition.onerror = (event) => {
        console.error(event.error);
        setIsListening(false);
        toast.error('Voice input error. Please try again.');
      };

      recognition.onend = () => setIsListening(false);

      recognition.start();
    } else {
      toast.error('Voice input not supported in this browser.');
    }
  };

  const handleSubmitFeedback = async () => {
    if (!feedbackText.trim()) {
      toast.error('Please enter or record some feedback first');
      return;
    }

    setSubmittingFeedback(true);
    try {
      await api.post('/feedback', {
        product_id: product.id,
        product_name: product.name,
        feedback_text: feedbackText
      });
      toast.success('Feedback sent to admin!');
      setFeedbackText('');
    } catch (error) {
      toast.error('Failed to submit feedback');
      console.error(error);
    } finally {
      setSubmittingFeedback(false);
    }
  };

  useEffect(() => {
    loadProduct();
    if (isAuthenticated()) {
      api.post('/activity/product-view', { product_id: id }).catch(() => {});
    }
  }, [id]);

  useEffect(() => {
    if (product) {
      setQuantity(minOrderQty);
    }
  }, [product, minOrderQty]);

  const loadProduct = async () => {
    setLoading(true);
    try {
      const response = await api.get(`/products/${id}`);
      setProduct(response.data);
      if (response.data.colors && response.data.colors.length > 0) {
        const available = response.data.colors.find(c => c.stock === undefined || c.stock > 0);
        setSelectedColor(available || response.data.colors[0]);
      }

      if (isAuthenticated()) {
        const cartRes = await api.get('/cart');
        const inCart = cartRes.data.items?.find(item => item.product_id === id);
        if (inCart) {
          setIsAdded(true);
        }
        setCartCount(cartRes.data.items?.length || 0);

        if (response.data.stock === 0) {
          try {
            const notifyRes = await api.get(`/products/${id}/notify-me/status`);
            setIsNotified(notifyRes.data.registered);
          } catch { /* non-critical */ }
        }
      }

      try {
        const suggestedRes = await api.get(`/products?category=${response.data.category || 'backpacks'}&limit=4`);
        const filtered = (suggestedRes.data || [])
          .filter(p => p.id !== id && p.price > 0 && p.images && p.images.length > 0)
          .slice(0, 4);
        setSuggestedProducts(filtered);
      } catch (err) {
        console.error('Failed to load suggestions');
      }
    } catch (error) {
      toast.error('Failed to load product');
      navigate('/');
    } finally {
      setLoading(false);
    }
  };

  const allImages = useMemo(() => {
    if (!product) return [];
    let list = [...(product.images || [])];

    const hasSpecificImage = selectedColor?.image && list.includes(selectedColor.image);

    if (selectedColor?.image && !hasSpecificImage) {
      list.unshift(selectedColor.image);
    }

    return list.length > 0 ? list : ['/placeholder.png'];
  }, [product, selectedColor]);

  useEffect(() => {
    if (allImages.length > 0) {
      allImages.forEach(img => {
        const fullUrl = getImgUrl(img, 1200);
        const imageObj = new Image();
        imageObj.src = fullUrl;
      });
    }
  }, [allImages]);


  const nextImage = () => setCurrentImageIndex((prev) => (prev + 1) % allImages.length);
  const prevImage = () => setCurrentImageIndex((prev) => (prev - 1 + allImages.length) % allImages.length);

  const handleTouchStart = (e) => {
    setTouchStart(e.targetTouches[0].clientX);
  };

  const handleTouchMove = (e) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const handleMouseMove = (e) => {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
    const xPerc = ((e.clientX - left) / width) * 100;
    const yPerc = ((e.clientY - top) / height) * 100;

    const lensWidth = 40;
    const lensHeight = 40;

    let lx = xPerc - (lensWidth / 2);
    let ly = yPerc - (lensHeight / 2);

    lx = Math.max(0, Math.min(lx, 100 - lensWidth));
    ly = Math.max(0, Math.min(ly, 100 - lensHeight));

    setZoomPos({
      x: xPerc,
      y: yPerc,
      lensX: lx,
      lensY: ly
    });
  };

  const handleTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > 50;
    const isRightSwipe = distance < -50;

    if (isLeftSwipe) {
      nextImage();
    } else if (isRightSwipe) {
      prevImage();
    }
    setTouchStart(null);
    setTouchEnd(null);
  };

  const handleAddToCart = async () => {
    if (!isAuthenticated()) {
      toast.error('Please login to add items to cart');
      navigate('/login');
      return false;
    }

    if (Number(quantity) < minOrderQty) {
      alert(`Minimum order quantity is ${minOrderQty} units. You cannot add less than this.`);
      return false;
    }

    setAdding(true);
    try {
      await api.post('/cart/update', {
        product_id: product.id,
        quantity,
        color: selectedColor ? selectedColor.name : 'Standard',
        price: product.price
      });
      setIsAdded(true);
      toast.success('Added to cart!');
      setTimeout(() => setIsAdded(false), 3000);
      const cartRes = await api.get('/cart');
      setCartCount(cartRes.data.items?.length || 0);

      return true;
    } catch (error) {
      toast.error('Failed to add to cart');
      return false;
    } finally {
      setAdding(false);
    }
  };

  const handleUpdateQuantity = async (newQty) => {
    if (newQty < minOrderQty) {
      toast.error(`Minimum order quantity is ${minOrderQty} units`);
      return;
    }

    if (newQty > product.stock) {
      toast.error(`Only ${product.stock} units available.`);
      setQuantity(product.stock);
      return;
    }

    setQuantity(newQty);
    setIsAdded(false);
  };

  const handleNotifyMe = async () => {
    if (!isAuthenticated()) {
      toast.error('Please login to use Notify Me');
      navigate('/login');
      return;
    }
    setNotifyLoading(true);
    try {
      const res = await api.post(`/products/${product.id}/notify-me`);
      setIsNotified(res.data.registered);
      toast.success(res.data.registered ? "You'll be notified when it's back in stock!" : 'Notification removed');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update notification');
    } finally {
      setNotifyLoading(false);
    }
  };

  const shareProduct = async () => {
    const toastId = toast.loading('Preparing images for sharing...');
    try {
      if (navigator.share) {
        try {
          const filePromises = allImages.map(async (url, i) => {
            const response = await fetch(url);
            const blob = await response.blob();
            return new File([blob], `${product.name.replace(/\s+/g, '_')}_${i + 1}.png`, { type: blob.type });
          });
          const files = await Promise.all(filePromises);
          if (navigator.canShare && navigator.canShare({ files })) {
            await navigator.share({ files, title: product.name, text: '' });
            toast.dismiss(toastId);
            return;
          }
        } catch (e) { /* fallthrough */ }
        await navigator.share({ title: product.name, url: allImages[0] });
        toast.dismiss(toastId);
      } else {
        await navigator.clipboard.writeText(allImages[0]);
        toast.dismiss(toastId);
        toast.success('Image link copied to clipboard');
      }
    } catch (err) {
      toast.dismiss(toastId);
      await navigator.clipboard.writeText(allImages[0]);
      toast.success('Image link copied to clipboard');
    }
  };

  if (loading || !product) {
    return (
      <div className="min-h-screen bg-neutral-50 dark:bg-neutral-900 flex flex-col">
        <Navbar cartCount={cartCount} />
        <div className="flex-1 flex items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-neutral-900 dark:border-white"></div>
        </div>
      </div>
    );
  }

  const finalPrice = Math.round(product.price).toLocaleString();
  const mrpPrice = product.mrp ? Math.round(product.mrp).toLocaleString() : null;

  return (
    <div className="min-h-screen bg-[#FDFDFD] dark:bg-black pb-56 md:pb-0 font-['Outfit']">
      <Navbar cartCount={cartCount} />

      <main className="max-w-7xl mx-auto pt-16 md:pt-20 pb-8 md:pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 lg:gap-10 items-start text-neutral-900 dark:text-white">

          {/* ── HERO IMAGE COLUMN ── */}
          <div className="lg:col-span-7 relative">
            <div className="flex flex-row gap-2 px-3 sm:px-4 lg:px-0 items-start">

              {/* Vertical thumbnails — desktop only */}
              {allImages.length > 1 && (
                <div className="hidden lg:flex flex-col gap-2 overflow-y-auto w-[64px] flex-shrink-0 max-h-[80vh]">
                  {allImages.map((img, i) => (
                    <button
                      key={i}
                      onClick={() => setCurrentImageIndex(i)}
                      className={`relative w-[64px] h-[60px] rounded-xl overflow-hidden flex-shrink-0 border-2 transition-all duration-300 bg-white ${
                        i === currentImageIndex
                          ? 'border-neutral-900 dark:border-white shadow-md'
                          : 'border-neutral-100 dark:border-neutral-800 opacity-50 hover:opacity-100'
                      }`}
                    >
                      <img src={getImgUrl(img, 150)} alt="" loading="lazy" className="w-full h-full object-contain p-1 mix-blend-multiply" />
                      {i === currentImageIndex && <div className="absolute inset-0 bg-neutral-900/10 dark:bg-white/10" />}
                    </button>
                  ))}
                </div>
              )}

              {/* Main image */}
              <div className="flex-1 relative">
                {/* Back + Share overlaid on image */}
                <div className="absolute top-4 left-4 z-20 flex items-center gap-2">
                  <button
                    onClick={handleBackNavigation}
                    className="w-10 h-10 flex items-center justify-center bg-white/90 dark:bg-neutral-800/90 backdrop-blur-md rounded-full shadow-lg text-neutral-900 dark:text-white active:scale-90 transition-transform"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  {fromCategory && (
                    <span className="hidden sm:block text-[10px] font-black uppercase tracking-widest text-neutral-600 dark:text-neutral-300 bg-white/80 dark:bg-neutral-800/80 backdrop-blur-md px-2.5 py-1 rounded-full">
                      {fromCategory.replace('-', ' ')}{fromSubCategory && fromSubCategory !== 'all' ? ` / ${fromSubCategory}` : ''}
                    </span>
                  )}
                </div>
                <div className="absolute top-4 right-4 z-20">
                  <button
                    onClick={shareProduct}
                    className="w-10 h-10 flex items-center justify-center bg-white/90 dark:bg-neutral-800/90 backdrop-blur-md rounded-full shadow-lg text-neutral-900 dark:text-white active:scale-90 transition-transform"
                    title="Share Product"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Main image stage — taller on mobile for hero feel */}
                <div
                  className="relative aspect-[4/5] sm:aspect-[1/1] bg-white dark:bg-neutral-900/50 rounded-[2rem] lg:rounded-[3rem] overflow-hidden group shadow-xl border border-neutral-100 dark:border-neutral-800 touch-pan-y transition-all hover:shadow-2xl cursor-zoom-in"
                  onMouseMove={(e) => { handleMouseMove(e); setShowZoom(true); }}
                  onMouseLeave={() => setShowZoom(false)}
                  onClick={() => setIsFullscreen(true)}
                >
                  <div className="relative w-full h-full bg-white flex items-center justify-center">
                    <AnimatePresence mode="wait">
                      <motion.img
                        key={allImages[currentImageIndex]}
                        src={getImgUrl(allImages[currentImageIndex], 1200)}
                        alt={product.name}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.3 }}
                        className="w-[85%] h-[85%] m-auto object-contain mix-blend-multiply"
                        onError={(e) => { e.target.src = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iODAwIiBoZWlnaHQ9IjYwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZmVmZWZlIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIyNCIgZmlsbD0iI2FhYSIgdGV4dC1hbmNob3I9Im1pZGRsZSI+SW1hZ2UgTWlzc2luZzwvdGV4dD48L3N2Zz4='; }}
                        onTouchStart={handleTouchStart}
                        onTouchMove={handleTouchMove}
                        onTouchEnd={handleTouchEnd}
                      />
                    </AnimatePresence>
                  </div>

                  {/* Nav arrows */}
                  {allImages.length > 1 && (
                    <>
                      <button onClick={(e) => { e.stopPropagation(); prevImage(); }} className="absolute left-3 top-1/2 -translate-y-1/2 bg-white/90 dark:bg-neutral-800/90 backdrop-blur-md p-2 rounded-xl shadow-md opacity-70 md:opacity-0 md:group-hover:opacity-100 transition-all z-20 active:scale-95">
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); nextImage(); }} className="absolute right-3 top-1/2 -translate-y-1/2 bg-white/90 dark:bg-neutral-800/90 backdrop-blur-md p-2 rounded-xl shadow-md opacity-70 md:opacity-0 md:group-hover:opacity-100 transition-all z-20 active:scale-95">
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  )}

                  {/* Fullscreen hint on hover */}
                  <div className="absolute bottom-4 right-4 z-20 opacity-0 group-hover:opacity-100 transition-opacity">
                    <div className="bg-black/40 backdrop-blur-md text-white text-[10px] font-black uppercase tracking-widest px-3 py-1.5 rounded-full flex items-center gap-1.5">
                      <Maximize2 className="w-3 h-3" /> Zoom
                    </div>
                  </div>

                  {product.next_stock_date && product.stock < 50 && (
                    <div className="absolute bottom-4 left-4 z-20">
                      <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="bg-blue-600 text-white text-[10px] font-black px-4 py-1.5 rounded-full shadow-lg">
                        NEXT STOCK: {new Date(product.next_stock_date).toLocaleDateString()}
                      </motion.div>
                    </div>
                  )}
                </div>

                {/* Mobile thumbnail strip */}
                {allImages.length > 1 && (
                  <div className="flex lg:hidden justify-center gap-1.5 mt-3 overflow-x-auto pb-1">
                    {allImages.map((img, i) => (
                      <button
                        key={i}
                        onClick={() => setCurrentImageIndex(i)}
                        className={`w-11 h-10 rounded-lg overflow-hidden border-2 flex-shrink-0 bg-white transition-all ${
                          i === currentImageIndex
                            ? 'border-neutral-900 dark:border-white'
                            : 'border-neutral-100 dark:border-neutral-700 opacity-50'
                        }`}
                      >
                        <img src={getImgUrl(img, 100)} alt="" className="w-full h-full object-contain p-0.5 mix-blend-multiply" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Desktop zoom window */}
                {showZoom && !('ontouchstart' in window) && (
                  <div className="absolute invisible lg:visible left-[102%] top-0 w-[480px] h-[480px] bg-white dark:bg-neutral-900 border-2 border-neutral-100 dark:border-neutral-800 rounded-[2rem] shadow-2xl z-[100] overflow-hidden">
                    <div className="w-full h-full" style={{ backgroundImage: `url(${getImgUrl(allImages[currentImageIndex], 1200)})`, backgroundPosition: `${zoomPos.x}% ${zoomPos.y}%`, backgroundSize: '300%', backgroundRepeat: 'no-repeat' }} />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── COMPACT DETAILS COLUMN ── */}
          <div className="lg:col-span-5 px-4 lg:px-0 pt-5 lg:pt-2 space-y-4">

            {/* Category + stock */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 text-[10px] font-black uppercase tracking-[0.2em] rounded-full">{product.category}</span>
              {product.is_new && <span className="px-3 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-300 text-[10px] font-black uppercase tracking-[0.2em] rounded-full">New Season</span>}
              <span className="ml-auto text-[10px] font-black uppercase tracking-widest text-neutral-400">{product.stock} in stock</span>
            </div>

            {/* Name — compact */}
            <h1 className="text-xl md:text-2xl lg:text-3xl font-black tracking-tight leading-[1.1] text-neutral-900 dark:text-white uppercase">
              {product.name}
            </h1>

            {product.description && !product.description.toLowerCase().startsWith('high-quality') && (
              <p className="text-neutral-400 dark:text-neutral-500 font-medium leading-relaxed text-sm italic">"{product.description}"</p>
            )}

            {/* Price — compact */}
            <div className="flex items-end gap-3">
              <div>
                {mrpPrice && (
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="text-xs font-bold text-neutral-400 line-through">₹{mrpPrice}</span>
                    {product.special_discount > 0 && (
                      <span className="text-[10px] font-black text-red-600 bg-red-50 dark:bg-red-900/10 px-2 py-0.5 rounded-md">+{product.special_discount}% EXTRA</span>
                    )}
                  </div>
                )}
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl md:text-3xl font-black text-neutral-900 dark:text-white tracking-tighter">₹{finalPrice}</span>
                  <span className="text-[10px] font-bold text-neutral-400 pb-0.5">/ unit</span>
                </div>
              </div>
            </div>

            {/* Colors — compact pill row */}
            {product.colors?.filter(c => !(c.stock !== undefined && c.stock <= 0)).length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">Available Colors</p>
                <div className="flex flex-wrap gap-1.5">
                  {/* Same-name colours (different ERP items) are shown once */}
                  {product.colors.filter(c => !(c.stock !== undefined && c.stock <= 0))
                    .filter((c, i, arr) => arr.findIndex(o => formatColorName(o.name) === formatColorName(c.name)) === i).map((c, i) => (
                    <div key={i} className="flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-neutral-100 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900">
                      <div className="w-2 h-2 rounded-full border border-white/20 flex-shrink-0" style={{ background: getColorBackground(c.name, c.hex || c.code) }} />
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 dark:text-neutral-400">{formatColorName(c.name)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Desktop buying controls — compact */}
            <div className="hidden md:block bg-white dark:bg-neutral-900/50 p-4 rounded-2xl border border-neutral-100 dark:border-neutral-800 shadow-sm space-y-4">
              {!product.is_upcoming ? (
                <>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-0.5">Inventory</p>
                      <p className="text-sm font-black text-neutral-900 dark:text-white">{product.stock} Units</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-0.5">Min. Order</p>
                      <p className="text-sm font-black text-neutral-900 dark:text-white">{minOrderQty} units</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Quantity</span>
                    <span className="text-[10px] font-bold text-blue-500">Min. {minOrderQty}</span>
                  </div>

                  <div className="flex items-center bg-neutral-50 dark:bg-neutral-800 rounded-xl p-1.5 border border-neutral-100 dark:border-neutral-700 h-11">
                    <button onClick={() => handleUpdateQuantity((quantity === '' ? 0 : quantity) - minOrderQty)} className="w-9 h-full flex items-center justify-center hover:bg-white dark:hover:bg-neutral-700 rounded-lg transition-colors dark:text-white">
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <input
                      type="tel"
                      name="quantity"
                      autoComplete="off"
                      inputMode="numeric"
                      value={quantity}
                      placeholder={`${minOrderQty}`}
                      onClick={(e) => e.stopPropagation()}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '' || /^[0-9]+$/.test(val)) {
                          setQuantity(val === '' ? '' : Number(val));
                        }
                      }}
                      onBlur={(e) => {
                        const val = parseInt(e.target.value);
                        if (isNaN(val) || val < 1) setQuantity(1);
                      }}
                      className="flex-1 text-center font-black text-base bg-transparent border-none outline-none dark:text-white p-0 placeholder:text-neutral-300 dark:placeholder:text-neutral-600"
                    />
                    <button onClick={() => handleUpdateQuantity((quantity === '' ? 0 : quantity) + minOrderQty)} disabled={quantity >= product.stock} className={`w-9 h-full flex items-center justify-center rounded-lg transition-colors dark:text-white ${quantity >= product.stock ? 'opacity-50 cursor-not-allowed' : 'hover:bg-white dark:hover:bg-neutral-700'}`}>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex gap-2.5">
                    {product.stock === 0 ? (
                      <button onClick={handleNotifyMe} disabled={notifyLoading} className={`flex-1 flex items-center justify-center gap-2 h-11 rounded-xl font-black text-xs uppercase tracking-widest transition-all active:scale-95 ${isNotified ? 'bg-amber-500 text-white' : 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'}`}>
                        {notifyLoading ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : isNotified ? <><BellOff className="w-4 h-4" /> Notified</> : <><Bell className="w-4 h-4" /> Notify Me</>}
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() => { if (!quantity || quantity < minOrderQty) { alert(`Minimum order quantity is ${minOrderQty} units.`); return; } handleAddToCart(); }}
                          disabled={adding || product.stock < minOrderQty}
                          className={`flex-1 flex items-center justify-center gap-2 h-11 rounded-xl font-black text-xs uppercase tracking-widest transition-all active:scale-95 shadow-sm ${product.stock < minOrderQty ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-400 cursor-not-allowed' : isAdded ? 'bg-green-600 text-white' : 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'}`}
                        >
                          {product.stock < minOrderQty ? 'Below MOQ' : isAdded ? 'Added ✓' : adding ? 'Adding...' : 'Add to Cart'}
                        </button>
                        <button onClick={() => navigate('/cart')} className="flex-1 flex items-center justify-center h-11 rounded-xl font-black text-xs uppercase tracking-widest border-2 border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white hover:border-neutral-900 dark:hover:border-white transition-all">
                          View Cart
                        </button>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <button disabled className="w-full h-11 rounded-xl font-black text-xs uppercase tracking-widest bg-neutral-100 dark:bg-neutral-800 text-neutral-400 flex items-center justify-center gap-2">
                  <ShoppingCart className="w-4 h-4" /> Coming Soon
                </button>
              )}
            </div>

            {/* Trust badges — compact horizontal */}
            <div className="hidden md:grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl border border-neutral-100 dark:border-neutral-800 flex items-center gap-2.5 bg-neutral-50/50 dark:bg-neutral-900/50">
                <div className="w-8 h-8 rounded-lg bg-white dark:bg-neutral-800 flex items-center justify-center flex-shrink-0">
                  <Package className="w-4 h-4 text-neutral-700 dark:text-neutral-200" />
                </div>
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest text-neutral-900 dark:text-white">Quality</p>
                  <p className="text-[10px] text-neutral-400 font-bold">Hand-inspected</p>
                </div>
              </div>
              <div className="p-3 rounded-xl border border-neutral-100 dark:border-neutral-800 flex items-center gap-2.5 bg-neutral-50/50 dark:bg-neutral-900/50">
                <div className="w-8 h-8 rounded-lg bg-white dark:bg-neutral-800 flex items-center justify-center flex-shrink-0">
                  <Truck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest text-neutral-900 dark:text-white">Delivery</p>
                  <p className="text-[10px] text-neutral-400 font-bold">Nationwide</p>
                </div>
              </div>
            </div>

            {/* Specs — compact */}
            {(() => {
              const isInvalid = (v) => {
                if (v === null || v === undefined) return true;
                const s = String(v).toLowerCase().trim();
                return s === 'nan' || s === 'none' || s === '-' || s === '' || s === 'null' || s === 'undefined';
              };
              const hasSpecs = !isInvalid(product.liter_capacity) || product.features?.some(f => {
                const parts = f.split(':');
                return parts.length >= 2 && !isInvalid(parts.slice(1).join(':').trim());
              });
              if (!hasSpecs) return null;
              return (
                <div className="space-y-3 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-black tracking-widest uppercase text-neutral-900 dark:text-white">Specs</h3>
                    <Layers className="w-3.5 h-3.5 text-neutral-400" />
                  </div>
                  <div className="grid grid-cols-2 gap-y-4 gap-x-4">
                    {!isInvalid(product.liter_capacity) && (
                      <div>
                        <div className="flex items-center gap-1 mb-0.5">
                          <Box className="w-3 h-3 text-blue-500" />
                          <p className="text-[9px] font-black uppercase tracking-widest text-neutral-400">Capacity</p>
                        </div>
                        <p className="text-sm font-bold text-neutral-900 dark:text-white">{product.liter_capacity}</p>
                      </div>
                    )}
                    {product.features?.map((feature, idx) => {
                      const parts = feature.split(':');
                      if (parts.length < 2) return null;
                      const label = parts[0];
                      const value = parts.slice(1).join(':').trim();
                      if (isInvalid(value)) return null;
                      const iconMap = {
                        'Material': <Layers className="w-3 h-3 text-orange-500" />,
                        'Compartments': <Layers className="w-3 h-3 text-indigo-500" />,
                        'Laptop Space': <Monitor className="w-3 h-3 text-blue-600" />,
                        'Rain Cover': <Droplets className="w-3 h-3 text-cyan-500" />,
                        'Size': <Ruler className="w-3 h-3 text-neutral-500" />,
                        'Height': <ArrowUpCircle className="w-3 h-3 text-emerald-500" />,
                        'Main Compartment': <Package className="w-3 h-3 text-purple-500" />,
                        'Pocket Compartment': <Box className="w-3 h-3 text-rose-500" />
                      };
                      const matchingLabel = Object.keys(iconMap).find(k => label.includes(k));
                      const icon = matchingLabel ? iconMap[matchingLabel] : <Package className="w-3 h-3 text-neutral-400" />;
                      return (
                        <div key={idx}>
                          <div className="flex items-center gap-1 mb-0.5">
                            {icon}
                            <p className="text-[9px] font-black uppercase tracking-widest text-neutral-400">{label}</p>
                          </div>
                          <p className="text-sm font-bold text-neutral-900 dark:text-white">{value}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Feedback — compact */}
            {isAuthenticated() && (
              <div className="space-y-3 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                    <MessageSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  </div>
                  <h3 className="text-xs font-black tracking-widest uppercase text-neutral-900 dark:text-white">Feedback</h3>
                  <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest">Voice enabled</span>
                </div>
                <div className="bg-neutral-50 dark:bg-neutral-900/50 rounded-xl p-3 border border-neutral-100 dark:border-neutral-800 space-y-3">
                  <div className="relative">
                    <textarea
                      value={feedbackText}
                      onChange={(e) => setFeedbackText(e.target.value)}
                      placeholder="Tap the mic to speak feedback..."
                      className="w-full min-h-[72px] bg-white dark:bg-neutral-800 rounded-lg p-3 text-xs font-medium border-none outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900 resize-none shadow-sm placeholder:text-neutral-300 dark:placeholder:text-neutral-600 dark:text-white"
                    />
                    <button
                      onClick={startListening}
                      className={`absolute right-2 bottom-2 p-2 rounded-full transition-all ${isListening ? 'bg-red-500 text-white animate-pulse' : 'bg-neutral-100 dark:bg-neutral-700 text-neutral-500 dark:text-neutral-400'}`}
                    >
                      <Mic className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex justify-end">
                    <button
                      onClick={handleSubmitFeedback}
                      disabled={submittingFeedback || !feedbackText.trim()}
                      className="px-4 py-2 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-lg font-black text-[10px] uppercase tracking-widest disabled:opacity-50 flex items-center gap-1.5 transition-all active:scale-95"
                    >
                      {submittingFeedback ? 'Sending...' : 'Send'} <Send className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* MOBILE STICKY BOTTOM BAR - Color + Qty + CTA */}
      {!product.is_upcoming && (
        <div className="fixed bottom-0 left-0 right-0 z-40 md:hidden">
          {/* Colour Row — only shown when colours exist */}
          {product.colors && product.colors.length > 0 && (
            <div className="bg-white/98 dark:bg-neutral-900/98 backdrop-blur-xl border-t border-neutral-100 dark:border-neutral-800 px-4 pt-3 pb-2">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-black uppercase tracking-[0.2em] text-neutral-400 dark:text-neutral-500 flex-shrink-0">COLOURS</span>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1 scrollbar-hide">
                {product.colors
                  .filter((c, i, arr) => arr.findIndex(o => formatColorName(o.name) === formatColorName(c.name)) === i)
                  .map((c, i) => {
                  // Same-name colours (different ERP items) show once; sold out only if all are
                  const same = product.colors.filter(o => formatColorName(o.name) === formatColorName(c.name));
                  const isOutOfStock = same.every(o => o.stock !== undefined && o.stock <= 0);
                  return (
                    <div
                      key={i}
                      title={`${formatColorName(c.name)}${isOutOfStock ? ' - out of stock' : ''}`}
                      className={`relative flex-shrink-0 w-8 h-8 rounded-xl border-2 border-neutral-200 dark:border-neutral-700 ${isOutOfStock ? 'opacity-30 grayscale' : 'opacity-90'}`}
                      style={{ background: getColorBackground(c.name, c.code || c.hex) }}
                    >
                      {isOutOfStock && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/10 rounded-[10px]">
                          <Lock className="w-3 h-3 text-neutral-600" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Qty + CTA Row */}
          <div className="bg-white/98 dark:bg-neutral-900/98 backdrop-blur-xl border-t border-neutral-100 dark:border-neutral-800 px-4 pt-3 flex items-center gap-2 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] dark:shadow-[0_-8px_30px_rgba(0,0,0,0.4)]" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
            {/* Back button */}
            <button
              onClick={handleBackNavigation}
              className="h-14 w-12 flex-shrink-0 flex items-center justify-center rounded-2xl bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-white active:scale-90 transition-transform"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            {/* Quantity stepper */}
            <div className="flex items-center bg-neutral-100 dark:bg-neutral-800 rounded-2xl p-1 h-14 border border-neutral-200 dark:border-neutral-700 flex-1">
              <button
                onClick={() => handleUpdateQuantity((quantity === '' ? 0 : quantity) - 1)}
                className="w-10 h-full flex items-center justify-center bg-white dark:bg-neutral-700 rounded-xl shadow-sm text-neutral-900 dark:text-white active:scale-90 transition-transform"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex-1 text-center flex flex-col justify-center px-1">
                <span className="text-xs font-black text-neutral-400 uppercase leading-none mb-0.5">Qty</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  name="quantity_footer"
                  autoComplete="off"
                  value={quantity}
                  placeholder={`${minOrderQty}+`}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '' || /^[0-9]+$/.test(val)) {
                      setQuantity(val === '' ? '' : Number(val));
                    }
                  }}
                  onBlur={(e) => {
                    const val = parseInt(e.target.value);
                    if (isNaN(val) || val < 1) {
                      setQuantity(1);
                    }
                  }}
                  className="w-full text-center font-black text-sm bg-transparent border-none outline-none leading-none focus:ring-0 p-0 text-neutral-900 dark:text-white placeholder:text-neutral-300"
                />
              </div>
              <button
                onClick={() => handleUpdateQuantity((quantity === '' ? 0 : quantity) + 1)}
                className="w-10 h-full flex items-center justify-center bg-white dark:bg-neutral-700 rounded-xl shadow-sm text-neutral-900 dark:text-white active:scale-90 transition-transform"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Add to Cart / Notify Me */}
            {product.stock === 0 ? (
              <button
                onClick={handleNotifyMe}
                disabled={notifyLoading}
                className={`flex-[1.3] flex items-center justify-center gap-2 h-14 rounded-2xl font-black text-xs uppercase tracking-[0.1em] shadow-xl active:scale-95 transition-all ${isNotified ? 'bg-amber-500 text-white' : 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 shadow-neutral-200 dark:shadow-none'}`}
              >
                {notifyLoading
                  ? <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white dark:border-neutral-900" />
                  : isNotified ? <><BellOff className="w-4 h-4" /> Notified</> : <><Bell className="w-4 h-4" /> Notify Me</>
                }
              </button>
            ) : (
              <button
                onClick={() => isAdded ? navigate('/cart') : handleAddToCart()}
                disabled={adding}
                className={`flex-[1.3] flex items-center justify-center gap-2 h-14 rounded-2xl font-black text-xs uppercase tracking-[0.1em] shadow-xl active:scale-95 transition-all ${isAdded
                  ? 'bg-green-600 text-white shadow-green-200 dark:shadow-none'
                  : 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 shadow-neutral-200 dark:shadow-none'
                  }`}
              >
                {adding
                  ? <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white dark:border-neutral-900" />
                  : isAdded ? 'View Cart' : 'Add to Cart'
                }
              </button>
            )}
          </div>
        </div>
      )}

      {/* Replaced Footer with Suggested Products */}
      <section className="py-12 bg-neutral-50 dark:bg-black border-t border-neutral-200 dark:border-neutral-900">
        <div className="max-w-7xl mx-auto px-6">
          <h3 className="text-2xl font-black uppercase tracking-tight text-neutral-900 dark:text-white mb-8">You Might Also Like</h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
            {suggestedProducts.map((p) => (
              <div
                key={p.id}
                onClick={() => { navigate(`/product/${p.id}`); window.scrollTo(0, 0); }}
                className="group cursor-pointer bg-white dark:bg-[#111] rounded-[1.5rem] md:rounded-[2rem] shadow-sm border border-neutral-200 dark:border-neutral-800 hover:shadow-xl transition-all duration-300 p-2 md:p-3 flex flex-col"
              >
                <div className="aspect-[1/1] bg-white rounded-xl md:rounded-[1.5rem] flex items-center justify-center transition-all border border-neutral-100 dark:border-none relative overflow-hidden">
                  <img src={getImgUrl(p.images[0], 400)} alt={p.name} className="w-[90%] h-[90%] m-auto object-contain p-2 md:p-6 mix-blend-multiply transition-transform duration-700 group-hover:scale-[1.05]" />

                  {p.special_discount > 0 && (
                    <div className="absolute top-3 left-3 md:top-4 md:left-4 z-10">
                      <div className="bg-red-600 text-white text-xs md:text-xs font-black px-3 py-1 md:px-4 md:py-1.5 rounded-full shadow-md uppercase tracking-wider">
                        +{p.special_discount}% EXTRA
                      </div>
                    </div>
                  )}
                </div>
                <div className="pt-3.5 md:pt-5 pb-2 px-2 md:px-3 flex flex-col flex-1 justify-end bg-transparent">
                  <h4 className="text-xs md:text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-[0.2em] mb-1">PRIORITY</h4>
                  <h4 className="text-sm md:text-base font-black text-neutral-900 dark:text-white uppercase tracking-tight line-clamp-2 mb-2 group-hover:text-red-600 transition-colors leading-snug">{p.name}</h4>
                  <p className="text-xs md:text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-widest">{p.category === 'backpacks' ? 'Backpack' : p.category}</p>
                  <div className="mt-auto flex flex-col pt-2">
                    <div className="flex items-center gap-2">
                      <span className="text-base md:text-xl font-black text-neutral-900 dark:text-white">₹{Math.round(p.price).toLocaleString()}</span>
                      {p.mrp > p.price && (
                        <span className="text-xs md:text-xs font-medium text-neutral-400 dark:text-neutral-500 line-through">₹{Math.round(p.mrp).toLocaleString()}</span>
                      )}
                    </div>
                      {(() => {
                        const disc = p.discount_percentage || (((p.mrp - p.price) / p.mrp) * 100);
                        const discFixed = Number(disc).toFixed(2);
                        if (disc > 0 && !['67.75', '67.76', '67.77', '67.78'].includes(discFixed)) {
                          return (
                            <span className="text-xs md:text-sm font-bold text-red-600">
                              {discFixed.replace(/\.00$/, '')}% OFF
                            </span>
                          );
                        }
                        return null;
                      })()}
                  </div>
                </div>
              </div>
            ))}
            {suggestedProducts.length === 0 && (
              <p className="text-neutral-400 col-span-full text-center py-10">No similar products found.</p>
            )}
          </div>
        </div>
      </section>
      <Footer />

      {/* Fullscreen Image Preview */}
      {
        isFullscreen && (
          <div className="fixed inset-0 z-[100] bg-white/95 backdrop-blur-xl flex flex-col">
            <div className="flex items-center justify-between p-6">
              <div>
                <h2 className="text-xl font-black text-neutral-900">{product.name}</h2>
                <p className="text-sm font-bold text-neutral-400">Preview</p>
              </div>
              <button
                onClick={() => setIsFullscreen(false)}
                className="w-12 h-12 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-900 hover:bg-neutral-200 transition-colors"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="flex-1 relative flex items-center justify-center bg-neutral-50/50 dark:bg-black/50">
              <MagnifyX
                src={allImages[currentImageIndex]}
                alt={product.name}
              />

              {/* Seamless Navigation Overlays */}
              <div className="absolute inset-y-0 left-0 right-0 flex items-center justify-between px-6 pointer-events-none">
                <button
                  onClick={() => prevImage()}
                  className="pointer-events-auto w-12 h-12 md:w-16 md:h-16 rounded-full bg-white/80 dark:bg-neutral-900/80 shadow-2xl flex items-center justify-center text-neutral-900 dark:text-white hover:scale-110 active:scale-95 transition-all outline-none backdrop-blur-md"
                >
                  <ChevronLeft className="w-8 h-8 md:w-10 md:h-10" />
                </button>
                <button
                  onClick={() => nextImage()}
                  className="pointer-events-auto w-12 h-12 md:w-16 md:h-16 rounded-full bg-white/80 dark:bg-neutral-900/80 shadow-2xl flex items-center justify-center text-neutral-900 dark:text-white hover:scale-110 active:scale-95 transition-all outline-none backdrop-blur-md"
                >
                  <ChevronRight className="w-8 h-8 md:w-10 md:h-10" />
                </button>
              </div>
            </div>

            <div className="p-8 flex justify-center gap-3">
              {allImages.map((img, i) => (
                <button
                  key={i}
                  onClick={() => setCurrentImageIndex(i)}
                  className={`w-16 h-16 rounded-xl overflow-hidden border-2 transition-all ${i === currentImageIndex ? 'border-blue-600 scale-110 shadow-lg' : 'border-transparent opacity-50'}`}
                >
                  <img src={img} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        )
      }
    </div>
  );
};

export default ProductDetail;
