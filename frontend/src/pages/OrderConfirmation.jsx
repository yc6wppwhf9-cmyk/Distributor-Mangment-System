import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { toast } from 'sonner';
import { CheckCircle, Package, Truck, Home, MapPin, Check, ArrowRight, Printer, AlertCircle } from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import api from '@/utils/api';
import { motion } from 'framer-motion';

const OrderConfirmation = () => {
  const { orderId } = useParams();
  const [order, setOrder] = useState(null);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);

  useEffect(() => {
    loadOrder();
  }, [orderId]);

  const loadOrder = async () => {
    setLoading(true);
    setFetchError(false);
    try {
      const orderRes = await api.get(`/orders/${orderId}`);
      setOrder(orderRes.data);
    } catch (error) {
      console.error('Failed to load order:', error);
      if (error.response?.status === 404) {
        // Genuinely not found — let the "Order Not Found" UI render
      } else {
        // Transient error (timeout, cold start, network) — the order likely exists
        setFetchError(true);
        toast.error('Could not load order. Please refresh the page.');
      }
    } finally {
      setLoading(false);
    }
    // Products are only needed for display names — load separately so a failure here
    // doesn't wipe out the order confirmation screen.
    try {
      const prodRes = await api.get('/products');
      setProducts(prodRes.data);
    } catch {
      // Non-critical — product names just won't appear
    }
  };

  const aggregateItems = (items) => {
    const grouped = {};
    items.forEach(item => {
      // Group by product id and color if color exists
      const key = `${item.product_id}-${item.color || 'none'}`;
      if (!grouped[key]) {
        grouped[key] = { ...item, quantity: 0 };
      }
      grouped[key].quantity += item.quantity;
    });
    return Object.values(grouped);
  };

  const handlePrint = () => {
    const printWindow = window.open('', '_blank');
    const aggregatedItems = aggregateItems(order.items);
    const itemsHtml = aggregatedItems.map(item => {
      const prod = products.find(p => p.id === item.product_id);
      return `
        <tr>
          <td style="padding: 12px; border-bottom: 1px solid #f1f5f9; font-weight: 500;">
            ${prod ? prod.name : 'Unknown Product'}
            ${item.color ? `<br><span style="font-size: 10px; color: #64748b; text-transform: uppercase;">Color: ${item.color}</span>` : ''}
          </td>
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
              <div class="section-label">Billed To</div>
              <strong style="font-size: 16px;">${order.user_name || 'B2B Client'}</strong><br>
              <span style="color: #475569; font-size: 14px; margin-top: 8px; display: inline-block;">
                ${order.shipping_address?.address || 'N/A'}<br>
                ${order.shipping_address?.city || ''} ${order.shipping_address?.pincode || ''}
              </span>
            </div>
            <div class="info-block" style="text-align: right;">
              <div class="section-label">Order Details</div>
              <div style="margin-bottom: 8px;"><b style="color: #64748b;">Order Ref Number:</b> <span style="font-weight: 700;">${order.order_number}</span></div>
              <div style="margin-bottom: 8px;"><b style="color: #64748b;">Invoice Date:</b> <span style="font-weight: 700;">${new Date(order.created_at).toLocaleDateString('en-GB')}</span></div>
              <div><b style="color: #64748b;">Payment Status:</b> <span style="font-weight: 800; color: #ca8a04; text-transform: uppercase;">${order.status}</span></div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="padding-left: 20px;">Item Description</th>
                <th style="text-align: center;">Qty</th>
                <th style="text-align: right;">Unit Rate</th>
                <th style="text-align: right; padding-right: 20px;">Net Amount</th>
              </tr>
            </thead>
            <tbody>${itemsHtml}</tbody>
          </table>

          <div class="total-container">
            <div class="total-label">Gross Total Payable</div>
            <div class="total-value">₹${Math.round(order.total_amount).toLocaleString()}</div>
          </div>

          <div class="footer-note">
            This is a system generated order summary. Final tax invoice will be shared post dispatch.
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const getStatusStep = () => {
    if (!order) return 1;
    switch (order.status.toLowerCase()) {
      case 'processing': return 1;
      case 'confirmed': return 2;
      case 'shipped': return 3;
      default: return 1;
    }
  };

  const currentStep = getStatusStep();

  const steps = [
    { title: 'Order Placed', icon: Package },
    { title: 'Confirmed', icon: CheckCircle },
    { title: 'Dispatched', icon: Truck }
  ];

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] dark:bg-black font-['Outfit'] flex flex-col">
        <Navbar cartCount={0} />
        <div className="flex-1 flex items-center justify-center">
          <div className="w-12 h-12 border-4 border-neutral-200 dark:border-neutral-800 border-t-green-600 rounded-full animate-spin"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] dark:bg-black font-['Outfit'] flex flex-col">
      <Navbar cartCount={0} />

      <main className="flex-1 py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-4xl mx-auto">
          {order ? (
            <div className="bg-white dark:bg-[#0a0a0a] rounded-[40px] shadow-2xl shadow-neutral-200/50 dark:shadow-none overflow-hidden border border-neutral-100 dark:border-neutral-800">
              {/* Success Header Area */}
              <div className="relative p-10 md:p-16 text-center bg-green-50/50 dark:bg-green-900/10 border-b border-green-100 dark:border-green-900/30">
                <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-green-500 to-emerald-400" />

                <motion.div
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1, transition: { type: 'spring', bounce: 0.5, duration: 0.8 } }}
                  className="w-24 h-24 bg-green-100 dark:bg-green-500/20 text-green-600 dark:text-green-400 rounded-full flex items-center justify-center mx-auto mb-8 relative"
                >
                  <div className="absolute inset-0 rounded-full animate-ping bg-green-100 dark:bg-green-500/20 opacity-75" />
                  <Check className="w-12 h-12 relative z-10" />
                </motion.div>

                <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1, transition: { delay: 0.2 } }}>
                  <p className="text-green-600 dark:text-green-400 font-bold uppercase tracking-[0.3em] text-xs mb-4">Transaction Successful</p>
                  <h1 className="text-4xl md:text-5xl font-black text-neutral-900 dark:text-white tracking-tighter uppercase" data-testid="order-confirmation-title">
                    Order Placed
                  </h1>
                </motion.div>
              </div>

              {/* Order Status Timeline */}
              <div className="p-8 md:p-12 border-b border-neutral-100 dark:border-neutral-800">
                <div className="max-w-2xl mx-auto">
                  <div className="relative flex justify-between items-center">
                    <div className="absolute top-1/2 left-0 w-full h-1 bg-neutral-100 dark:bg-neutral-800 -translate-y-1/2 z-0"></div>
                    <div className="absolute top-1/2 left-0 h-1 bg-green-500 -translate-y-1/2 z-0 transition-all duration-1000 ease-out"
                      style={{ width: `${(currentStep - 1) * 50}%` }}></div>

                    {steps.map((step, idx) => {
                      const StepIcon = step.icon;
                      const isActive = idx + 1 <= currentStep;
                      return (
                        <div key={idx} className="relative z-10 flex flex-col items-center gap-3">
                          <div className={`w-12 h-12 rounded-full flex items-center justify-center border-4 border-white dark:border-[#0a0a0a] transition-colors duration-500
                            ${isActive ? 'bg-green-500 text-white' : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-400'}
                          `}>
                            <StepIcon className="w-5 h-5" />
                          </div>
                          <span className={`text-xs font-bold uppercase tracking-widest absolute -bottom-8 w-max text-center
                            ${isActive ? 'text-neutral-900 dark:text-white' : 'text-neutral-400 dark:text-neutral-600'}
                          `}>
                            {step.title}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* Order Details & Summary Grid */}
              <div className="p-8 md:p-12 bg-white dark:bg-black">
                <div className="grid grid-cols-1 gap-12">

                  {/* Right Column: Actions */}
                  <div className="flex flex-col justify-center gap-4 max-w-md mx-auto w-full">
                    <button
                      onClick={handlePrint}
                      className="w-full h-16 flex items-center justify-center gap-3 bg-neutral-900 dark:bg-white text-white dark:text-black rounded-2xl font-black uppercase tracking-[0.2em] text-xs hover:bg-black dark:hover:bg-neutral-200 transition-all shadow-xl shadow-neutral-900/20 dark:shadow-none hover:-translate-y-1"
                    >
                      <Printer className="w-4 h-4" /> Download Order Summary
                    </button>

                    <Link
                      to="/"
                      className="w-full h-16 flex items-center justify-center gap-3 bg-white dark:bg-neutral-900 border-2 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-white rounded-2xl font-black uppercase tracking-[0.2em] text-xs hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-all"
                    >
                      Continue Shopping <ArrowRight className="w-4 h-4" />
                    </Link>

                    {order?.status === 'processing' && (
                      <div className="mt-8 pt-8 border-t border-red-100 dark:border-red-900/30">
                        <button
                          onClick={async () => {
                            if (window.confirm('WARNING: Are you sure you want to cancel this B2B order request? This action cannot be reversed.')) {
                              try {
                                await api.put(`/orders/${orderId}/cancel`);
                                toast.success('Order cancelled successfully');
                                loadOrder();
                              } catch (error) {
                                toast.error('Failed to cancel order');
                              }
                            }
                          }}
                          className="w-full text-center text-xs font-bold uppercase tracking-widest text-red-600 dark:text-red-500 hover:text-red-700 dark:hover:text-red-400 transition-colors p-2"
                        >
                          Request Order Cancellation
                        </button>
                        <p className="text-center text-xs text-neutral-400 mt-2">Only available during 'processing' state</p>
                      </div>
                    )}
                  </div>

                </div>
              </div>
            </div>
          ) : fetchError ? (
            <div className="bg-white dark:bg-[#0a0a0a] rounded-[40px] p-24 text-center border border-neutral-100 dark:border-neutral-800 shadow-xl">
              <Package className="w-20 h-20 text-neutral-200 dark:text-neutral-800 mx-auto mb-6" />
              <h2 className="text-3xl font-black text-neutral-900 dark:text-white mb-2 uppercase tracking-tight">Failed to Load Order</h2>
              <p className="text-lg font-medium text-neutral-500 mb-10">Your order was placed successfully, but we could not fetch the details. Please refresh.</p>
              <button
                onClick={loadOrder}
                className="inline-flex h-14 px-8 items-center justify-center bg-black dark:bg-white text-white dark:text-black rounded-2xl font-black uppercase tracking-[0.2em] text-xs"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#0a0a0a] rounded-[40px] p-24 text-center border border-neutral-100 dark:border-neutral-800 shadow-xl">
              <Package className="w-20 h-20 text-neutral-200 dark:text-neutral-800 mx-auto mb-6" />
              <h2 className="text-3xl font-black text-neutral-900 dark:text-white mb-2 uppercase tracking-tight">Order Not Found</h2>
              <p className="text-lg font-medium text-neutral-500 mb-10">The security perimeter could not locate the requested order ID.</p>
              <Link
                to="/"
                className="inline-flex h-14 px-8 items-center justify-center bg-black dark:bg-white text-white dark:text-black rounded-2xl font-black uppercase tracking-[0.2em] text-xs"
              >
                Return to Base
              </Link>
            </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default OrderConfirmation;
