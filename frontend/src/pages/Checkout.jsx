import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { toast } from 'sonner';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import api, { getImgUrl } from '@/utils/api';

import { motion } from 'framer-motion';
import {
  MapPin, Building2, Landmark, PhoneCall,
  ArrowRight, ShieldCheck, Truck, PackageCheck, Lock, ChevronLeft
} from 'lucide-react';

const Checkout = () => {
  const [cart, setCart] = useState(null);
  const [products, setProducts] = useState({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    address: '',
    city: '',
    pincode: '',
    phone: ''
  });

  useEffect(() => {
    loadCart();
    loadUserProfile();
  }, []);

  const loadUserProfile = async () => {
    try {
      const response = await api.get('/users/me');
      if (response.data) {
        setFormData({
          address: response.data.address || '',
          city: response.data.city || '',
          pincode: response.data.pincode || '',
          phone: response.data.phone || ''
        });
      }
    } catch (error) {
      // User profile not found, keep empty form
    }
  };

  const loadCart = async () => {
    setLoading(true);
    try {
      const response = await api.get('/cart');
      if (!response.data.items || response.data.items.length === 0) {
        toast.error('Your cart is empty');
        navigate('/cart');
        return;
      }
      setCart(response.data);

      const productPromises = (response.data.items || []).map(item =>
        api.get(`/products/${item.product_id}`)
      );
      const productResponses = await Promise.allSettled(productPromises);
      const productsMap = {};
      productResponses.forEach(result => {
        if (result.status === 'fulfilled') {
          productsMap[result.value.data.id] = result.value.data;
        }
      });
      setProducts(productsMap);
    } catch (error) {
      toast.error('Failed to load cart');
      navigate('/cart');
    } finally {
      setLoading(false);
    }
  };

  const calculateTotal = () => {
    if (!cart || !cart.items) return 0;
    return Math.round(cart.items.reduce((total, item) => total + (item.price * item.quantity), 0));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);

    try {
      const response = await api.post('/orders', {
        items: cart.items,
        total_amount: calculateTotal(),
        shipping_address: formData
      });

      toast.success('Order Placed Successfully!');
      const confirmedId = response.data?.id;
      navigate(confirmedId ? `/order-confirmation/${confirmedId}` : '/orders');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to place order');
    } finally {
      setSubmitting(false);
    }
  };

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const fadeInUp = {
    initial: { opacity: 0, y: 30 },
    animate: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] } }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] dark:bg-black flex flex-col">
        <Navbar cartCount={0} />
        <div className="flex-1 flex items-center justify-center">
          <div className="w-12 h-12 border-4 border-neutral-200 dark:border-neutral-800 border-t-red-600 rounded-full animate-spin"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] dark:bg-black font-['Outfit'] pb-20 transition-colors duration-300">
      <Navbar cartCount={cart?.items?.length || 0} />

      <div className="max-w-7xl mx-auto px-4 md:px-8 py-10">
        {/* Header Section */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12 border-b border-neutral-200 dark:border-neutral-800 pb-8">
          <motion.div initial="initial" animate="animate" variants={fadeInUp}>
            <Link to="/cart" className="inline-flex items-center gap-2 text-xs font-bold text-neutral-500 hover:text-black dark:hover:text-white uppercase tracking-widest mb-6 transition-colors">
              <ChevronLeft className="w-4 h-4" /> Return to Cart
            </Link>
            <h1 className="text-4xl md:text-5xl font-black text-black dark:text-white tracking-tighter uppercase leading-none">
              Secure <span className="text-transparent bg-clip-text bg-gradient-to-r from-red-600 to-red-400">Checkout</span>
            </h1>
          </motion.div>

          <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="flex items-center gap-4 text-neutral-600 dark:text-neutral-300 font-bold uppercase tracking-widest text-xs bg-white dark:bg-neutral-900/50 px-6 py-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm backdrop-blur-md">
            <Lock className="w-4 h-4 text-neutral-400" />
            256-Bit Encrypted
          </motion.div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          {/* Shipping Form Card */}
          <div className="lg:col-span-7 space-y-8">
            <motion.div
              initial="initial" animate="animate" variants={fadeInUp}
              className="bg-white dark:bg-[#0a0a0a] rounded-[32px] p-8 md:p-10 border border-neutral-200 dark:border-neutral-800 shadow-xl shadow-neutral-200/50 dark:shadow-none relative overflow-hidden"
            >
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-red-600 to-red-400" />

              <div className="flex items-center gap-4 mb-8">
                <div className="w-12 h-12 rounded-full bg-red-50 dark:bg-red-500/10 flex items-center justify-center">
                  <MapPin className="w-5 h-5 text-red-600 dark:text-red-400" />
                </div>
                <div>
                  <h2 className="text-2xl font-black text-neutral-900 dark:text-white uppercase tracking-tight">Delivery Details</h2>
                  <p className="text-xs font-medium text-neutral-500 uppercase tracking-widest mt-1">Where should we send your bulk order?</p>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="space-y-2">
                  <label htmlFor="address" className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest block ml-1">
                    Complete Address
                  </label>
                  <div className="relative group">
                    <Building2 className="absolute left-5 top-5 w-5 h-5 text-neutral-400 group-focus-within:text-black dark:group-focus-within:text-white transition-colors" />
                    <textarea
                      id="address"
                      name="address"
                      value={formData.address}
                      onChange={handleChange}
                      className="w-full pl-14 pr-6 py-5 bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 rounded-2xl focus:ring-4 focus:ring-red-500/10 focus:border-red-500 dark:focus:border-red-500 transition-all font-semibold text-black dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-600 outline-none resize-none"
                      rows="3"
                      placeholder="Street name, Building No, Area..."
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest block ml-1">City</label>
                    <div className="relative group">
                      <Landmark className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-neutral-400 group-focus-within:text-black dark:group-focus-within:text-white transition-colors" />
                      <input
                        name="city"
                        value={formData.city}
                        onChange={handleChange}
                        className="w-full pl-14 pr-6 py-5 bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 rounded-2xl focus:ring-4 focus:ring-red-500/10 focus:border-red-500 dark:focus:border-red-500 transition-all font-semibold text-neutral-900 dark:text-white placeholder:text-neutral-400 outline-none"
                        placeholder="e.g. Mumbai"
                        required
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest block ml-1">Pincode</label>
                    <input
                      name="pincode"
                      value={formData.pincode}
                      onChange={handleChange}
                      inputMode="numeric"
                      maxLength={6}
                      className="w-full px-6 py-5 bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 rounded-2xl focus:ring-4 focus:ring-red-500/10 focus:border-red-500 dark:focus:border-red-500 transition-all font-semibold text-neutral-900 dark:text-white placeholder:text-neutral-400 outline-none"
                      placeholder="e.g. 400001"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest block ml-1">Phone Number</label>
                  <div className="relative group">
                    <PhoneCall className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-neutral-400 group-focus-within:text-black dark:group-focus-within:text-white transition-colors" />
                    <input
                      name="phone"
                      type="tel"
                      inputMode="tel"
                      value={formData.phone}
                      onChange={handleChange}
                      className="w-full pl-14 pr-6 py-5 bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 rounded-2xl focus:ring-4 focus:ring-red-500/10 focus:border-red-500 dark:focus:border-red-500 transition-all font-semibold text-neutral-900 dark:text-white placeholder:text-neutral-400 outline-none"
                      required
                      placeholder="Enter 10-digit mobile number"
                    />
                  </div>
                </div>

                <div className="pt-8 mt-8 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="group relative w-full py-6 bg-black dark:bg-white text-white dark:text-black rounded-2xl font-black uppercase tracking-[0.2em] text-xs flex items-center justify-center gap-4 hover:shadow-2xl hover:shadow-black/20 dark:hover:shadow-white/10 transition-all disabled:opacity-50 overflow-hidden"
                  >
                    <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:animate-[shimmer_1.5s_infinite]" />
                    <span className="relative flex items-center gap-3">
                      {submitting ? (
                        <>Processing Order <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /></>
                      ) : (
                        <>Confirm & Complete Order <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" /></>
                      )}
                    </span>
                  </button>
                  <p className="text-center mt-4 text-xs font-bold text-neutral-400 uppercase tracking-widest">
                    By confirming, you agree to our B2B terms of service
                  </p>
                </div>
              </form>
            </motion.div>
          </div>

          {/* Premium Order Summary Card */}
          <div className="lg:col-span-5 relative">
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0, transition: { duration: 0.6, delay: 0.2 } }}
              className="bg-[#050505] rounded-[32px] p-8 md:p-10 text-white shadow-2xl shadow-black/40 md:sticky md:top-24 border border-neutral-800/50 overflow-hidden"
            >
              {/* Premium Background Effects */}
              <div className="absolute -top-32 -right-32 w-64 h-64 bg-red-600/20 rounded-full blur-[100px]" />
              <div className="absolute -bottom-32 -left-32 w-64 h-64 bg-neutral-600/20 rounded-full blur-[100px]" />

              <h2 className="text-2xl font-black uppercase tracking-tighter mb-8 relative flex items-center justify-between">
                Order <span className="text-neutral-500">Summary</span>
                <span className="text-xs font-bold bg-white/10 px-3 py-1.5 rounded-full tracking-widest">{cart?.items?.length || 0} Items</span>
              </h2>

              <div className="space-y-4 mb-8 relative max-h-[40vh] overflow-y-auto pr-2 scrollbar-hide">
                {cart?.items.map((item, idx) => {
                  const product = products[item.product_id];
                  return (
                    <div key={idx} className="flex gap-4 p-4 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors">
                      {product && product.images && product.images[0] ? (
                        <div className="w-16 h-16 rounded-xl bg-white/10 flex items-center justify-center overflow-hidden flex-shrink-0">
                          <img src={getImgUrl(product.images[0])} alt={product.name} className="w-full h-full object-cover" />
                        </div>
                      ) : (
                        <div className="w-16 h-16 rounded-xl bg-white/10 flex items-center justify-center flex-shrink-0">
                          <PackageCheck className="w-6 h-6 text-neutral-500" />
                        </div>
                      )}

                      <div className="flex-1 flex flex-col justify-center">
                        <div className="flex justify-between items-start">
                          <div>
                            <span className="text-xs font-black text-white uppercase tracking-tight block leading-tight">
                              {product ? product.name : `Bulk Item #${idx + 1}`}
                            </span>
                            {item.color && (
                              <span className="text-xs font-bold text-neutral-400 capitalize flex items-center gap-1 mt-1">
                                <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: item.color, border: '1px solid #404040' }}></span>
                                {item.color}
                              </span>
                            )}
                          </div>
                          <span className="text-sm font-black text-white tracking-tighter">
                            ₹{Math.round(item.price * item.quantity).toLocaleString()}
                          </span>
                        </div>
                        <div className="mt-2 text-xs font-bold text-neutral-500 uppercase tracking-widest">
                          {item.quantity} Units Total
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-4 relative">
                <div className="flex justify-between items-center text-neutral-400 font-bold uppercase tracking-widest text-xs">
                  <span>Subtotal</span>
                  <span className="text-white">₹{calculateTotal().toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center text-neutral-400 font-bold uppercase tracking-widest text-xs">
                  <span>Shipping Cost</span>
                  <span className="text-green-400 flex items-center gap-1 bg-green-400/10 px-2 py-1 rounded">
                    <Truck className="w-3 h-3" /> FREE
                  </span>
                </div>

                <div className="pt-6 mt-6 border-t border-white/10">
                  <div className="flex justify-between items-end">
                    <div>
                      <span className="text-xs font-black text-neutral-500 uppercase tracking-[0.3em] block mb-1">Total Payable</span>
                      <span className="text-xs text-neutral-400 font-medium">Includes all taxes & duties</span>
                    </div>
                    <span className="text-4xl font-black tracking-tighter text-white">
                      ₹{calculateTotal().toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-8 bg-neutral-900/50 backdrop-blur-md rounded-2xl p-5 border border-white/5 relative flex items-start gap-4">
                <ShieldCheck className="w-8 h-8 text-neutral-400 flex-shrink-0" />
                <p className="text-xs font-bold text-neutral-400 leading-relaxed uppercase tracking-wider">
                  <strong className="text-white block mb-1">B2B Trade Guarantee</strong>
                  Your bulk order is protected. A verified pro-forma invoice will be generated upon final confirmation.
                </p>
              </div>
            </motion.div>
          </div>
        </div>
      </div>
      <Footer />
    </div>
  );
};

export default Checkout;
