import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Trash2, ShoppingBag, ArrowRight } from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import api, { getImgUrl } from '@/utils/api';

const Cart = () => {
  const [cart, setCart] = useState(null);
  const [products, setProducts] = useState({});
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    loadCart();
  }, []);

  const loadCart = async () => {
    setLoading(true);
    try {
      const response = await api.get('/cart');
      setCart(response.data);

      const productPromises = (response.data.items || []).map(item =>
        api.get(`/products/${item.product_id}`)
      );
      const productResponses = await Promise.all(productPromises);
      const productsMap = {};
      productResponses.forEach(res => {
        productsMap[res.data.id] = res.data;
      });
      setProducts(productsMap);
    } catch (error) {
      toast.error('Failed to load cart');
    } finally {
      setLoading(false);
    }
  };

  const handleRemove = async (productId, color) => {
    try {
      await api.post('/cart/remove', null, {
        params: { product_id: productId, color }
      });
      toast.success('Item removed');
      loadCart();
    } catch (error) {
      toast.error('Failed to remove item');
    }
  };

  const calculateTotal = () => {
    if (!cart || !cart.items) return 0;
    return Math.round(cart.items.reduce((total, item) => total + (item.price * item.quantity), 0));
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-neutral-50 dark:bg-black flex flex-col">
        <Navbar cartCount={0} />
        <div className="flex-1 flex items-center justify-center">
          <div className="w-12 h-12 border-4 border-neutral-200 dark:border-neutral-800 border-t-red-600 rounded-full animate-spin"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] dark:bg-black font-['Outfit']">
      <Navbar cartCount={cart?.items?.length || 0} />

      <div className="max-w-7xl mx-auto px-4 md:px-8 py-10 md:py-20 min-h-[70vh]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
          <div>
            <span className="text-red-500 font-black text-xs uppercase tracking-[0.4em] block mb-2">Review Your Order</span>
            <h1 className="text-4xl md:text-6xl font-black text-neutral-900 dark:text-white tracking-tighter uppercase leading-none">
              Shopping <span className="text-neutral-400 dark:text-neutral-600">Cart</span>
            </h1>
          </div>
          <p className="text-neutral-500 dark:text-neutral-400 font-bold uppercase tracking-widest text-xs">
            {cart?.items?.length || 0} Items Selected
          </p>
        </div>

        {!cart || !cart.items || cart.items.length === 0 ? (
          <div className="bg-white dark:bg-black rounded-[40px] px-8 py-24 text-center border border-neutral-100 dark:border-neutral-800 shadow-sm transition-all hover:shadow-xl group">
            <div className="w-24 h-24 bg-neutral-50 dark:bg-neutral-900 rounded-full flex items-center justify-center mx-auto mb-8 group-hover:scale-110 transition-transform duration-500">
              <ShoppingBag className="w-10 h-10 text-neutral-300 dark:text-neutral-700" />
            </div>
            <h2 className="text-3xl font-black text-neutral-900 dark:text-white uppercase tracking-tight mb-4 leading-none">Your Cart is Empty</h2>
            <p className="text-neutral-500 dark:text-neutral-400 font-medium mb-10 max-w-sm mx-auto text-lg leading-relaxed">Looks like you haven't added anything to your selection yet.</p>
            <Link
              to="/category/backpacks"
              className="inline-flex items-center gap-3 px-10 py-5 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-2xl font-black uppercase tracking-[0.2em] text-xs hover:bg-red-600 dark:hover:bg-red-400 transition-all hover:-translate-y-1 shadow-2xl shadow-neutral-900/20 dark:shadow-none"
            >
              Start Browsing <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            {/* Cart Items List */}
            <div className="lg:col-span-8 space-y-6">
              {cart.items.map((item, idx) => {
                const product = products[item.product_id];
                if (!product) return null;

                return (
                  <div key={idx} className="group bg-white dark:bg-black rounded-[32px] p-4 md:p-8 flex flex-col md:flex-row items-center gap-8 border border-neutral-100 dark:border-neutral-800 transition-all hover:shadow-2xl hover:border-transparent">
                    <div className="w-full md:w-32 h-48 md:h-32 bg-neutral-50 dark:bg-neutral-900 rounded-2xl p-4 overflow-hidden flex-shrink-0 flex items-center justify-center">
                      <img
                        src={getImgUrl(product.images[0])}
                        alt={product.name}
                        className="w-full h-full object-contain mix-blend-multiply dark:mix-blend-normal group-hover:scale-110 transition-transform duration-500"
                      />
                    </div>

                    <div className="flex-1 text-center md:text-left">
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                        <div>
                          <p className="text-xs font-black text-red-600 dark:text-red-400 uppercase tracking-widest mb-1">{product.category}</p>
                          <h3 className="text-2xl font-black text-neutral-900 dark:text-white uppercase tracking-tighter leading-none mb-3">
                            {product.name}
                          </h3>
                        </div>
                        <button
                          onClick={() => handleRemove(item.product_id, item.color)}
                          className="w-12 h-12 bg-neutral-50 dark:bg-neutral-900 text-neutral-300 dark:text-neutral-700 rounded-2xl flex items-center justify-center hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-400 transition-all self-center md:self-start"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </div>

                      <div className="flex flex-col md:flex-row md:items-end justify-between mt-6 pt-6 border-t border-neutral-50 dark:border-neutral-800 gap-6">
                        <div className="flex items-center justify-center md:justify-start gap-8">
                          <div>
                            <span className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest block mb-1">Quantity</span>
                            <span className="text-lg font-black text-neutral-900 dark:text-white">{item.quantity} units</span>
                          </div>
                          <div>
                            <span className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest block mb-1">Unit Price</span>
                            <span className="text-lg font-black text-neutral-900 dark:text-white">₹{Math.round(item.price).toLocaleString()}</span>
                          </div>
                        </div>
                        <div className="text-center md:text-right">
                          <span className="text-xs font-black text-neutral-400 dark:text-neutral-500 uppercase tracking-widest block mb-1">Subtotal</span>
                          <span className="text-2xl font-black text-neutral-900 dark:text-white tracking-tighter">
                            ₹{Math.round(item.price * item.quantity).toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Premium Summary Card */}
            <div className="lg:col-span-4 lg:sticky lg:top-24">
              <div className="bg-black dark:bg-black rounded-[40px] p-8 md:p-10 text-white shadow-2xl shadow-black/40 dark:shadow-none relative overflow-hidden dark:border dark:border-white/5">
                <div className="absolute top-0 right-0 w-32 h-32 bg-red-600/10 rounded-full blur-3xl -mr-16 -mt-16" />

                <h2 className="text-3xl font-black uppercase tracking-tighter mb-10 relative">Order <span className="text-neutral-500">Summary</span></h2>

                <div className="space-y-6 mb-10 relative">
                  <div className="flex justify-between items-center pb-6 border-b border-white/10 text-neutral-400 font-bold uppercase tracking-widest text-xs">
                    <span>Selected Items</span>
                    <span className="text-white">{cart.items.length}</span>
                  </div>
                  <div className="flex justify-between items-center text-neutral-400 font-bold uppercase tracking-widest text-xs">
                    <span>Subtotal</span>
                    <span className="text-white">₹{calculateTotal().toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between items-center pt-2">
                    <span className="bg-white/10 text-white text-xs font-black px-3 py-1.5 rounded-full uppercase tracking-widest">
                      Shipping
                    </span>
                    <span className="text-green-500 font-black">FREE SERVICE</span>
                  </div>
                </div>

                <div className="pt-8 border-t border-white/20 mb-10 relative">
                  <div className="flex justify-between items-end">
                    <span className="text-xs font-black text-neutral-400 uppercase tracking-[0.3em]">Total Amount</span>
                    <span className="text-4xl font-black tracking-tighter">₹{calculateTotal().toLocaleString()}</span>
                  </div>
                </div>

                <button
                  onClick={() => navigate('/checkout')}
                  className="group w-full py-6 bg-red-600 text-white rounded-3xl font-black uppercase tracking-[0.2em] text-xs flex items-center justify-center gap-4 hover:bg-white hover:text-neutral-950 transition-all shadow-xl shadow-red-600/20 active:scale-95"
                >
                  Confirm & Checkout <ArrowRight className="w-5 h-5 group-hover:translate-x-2 transition-transform" />
                </button>

                <p className="mt-8 text-center text-xs font-bold text-neutral-500 uppercase tracking-widest">
                  Secure Checkout • Instant Fulfilment
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      <Footer />
    </div>
  );
};

export default Cart;
