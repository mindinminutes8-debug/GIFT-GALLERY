import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Clock,
  Copy,
  Gift,
  Lock,
  MapPin,
  Package,
  Truck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { copyToClipboardSafely } from '../services/paymentService';
import { trackOrderByNumber } from '../services/supabaseApiService';
import { Order, OrderStatus } from '../types/store';
import { formatINR } from '../utils/formatters';

const STEPS: Array<{
  key: OrderStatus;
  label: string;
  icon: typeof Clock;
  desc: string;
}> = [
  { key: 'pending', label: 'Placed', icon: Clock, desc: 'Order received' },
  {
    key: 'confirmed',
    label: 'Confirmed',
    icon: CheckCircle2,
    desc: 'Verified & queued',
  },
  { key: 'packed', label: 'Packed', icon: Box, desc: 'Gift-wrapped & packed' },
  { key: 'shipped', label: 'Shipped', icon: Truck, desc: 'Dispatched via courier' },
  {
    key: 'out_for_delivery',
    label: 'Out for Delivery',
    icon: Truck,
    desc: 'Arriving today',
  },
  { key: 'delivered', label: 'Delivered', icon: Gift, desc: 'Delivered safely' },
];

function formatStatusLabel(status: OrderStatus | string): string {
  switch (status) {
    case 'confirmed':
      return 'Confirmed';
    case 'packed':
      return 'Packed';
    case 'shipped':
      return 'Shipped';
    case 'out_for_delivery':
      return 'Out for Delivery';
    case 'delivered':
      return 'Delivered';
    case 'cancelled':
      return 'Cancelled';
    default:
      return 'Pending';
  }
}

export const TrackOrderPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialId = searchParams.get('orderId') || '';
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const [orderIdInput, setOrderIdInput] = useState(initialId);
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);

  const lookupOrder = useCallback(
    async (targetId: string) => {
      const cleanId = targetId.trim().replace(/^#/, '');
      if (!cleanId) return;

      if (!user) {
        setOrder(null);
        setNeedsAuth(true);
        setError('Please sign in with the account used to place this order.');
        return;
      }

      setLoading(true);
      setError('');
      setNeedsAuth(false);
      setOrder(null);
      try {
        const fetched = await trackOrderByNumber(cleanId);
        setOrder(fetched);
      } catch (err: unknown) {
        console.error('Track order error:', err);
        const message = err instanceof Error ? err.message : 'Unable to find order.';
        if (
          message.toLowerCase().includes('sign in') ||
          message.toLowerCase().includes('authentication')
        ) {
          setNeedsAuth(true);
        }
        setError(message);
      } finally {
        setLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (initialId && !authLoading) {
      setOrderIdInput(initialId);
      void lookupOrder(initialId);
    }
  }, [initialId, authLoading, lookupOrder]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await lookupOrder(orderIdInput);
  };

  const getStepIndex = (status: OrderStatus) => {
    const idx = STEPS.findIndex((s) => s.key === status);
    return idx === -1 ? 0 : idx;
  };

  const activeIdx = order ? getStepIndex(order.status) : 0;

  return (
    <div className="pb-16 sm:pb-20 bg-cream min-h-screen">
      <div className="bg-burgundy text-white py-10 sm:py-16 md:py-24 mb-8 sm:mb-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4 sm:space-y-6">
          <div className="w-14 h-14 sm:w-16 sm:h-16 bg-white/10 rounded-2xl sm:rounded-3xl flex items-center justify-center mx-auto backdrop-blur-md">
            <Package className="w-7 h-7 sm:w-8 sm:h-8 text-gold" />
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-6xl font-serif font-black uppercase tracking-tight">
            Track Your Order
          </h1>
          <p className="text-white/70 max-w-md mx-auto text-xs sm:text-sm font-medium uppercase tracking-[0.15em] sm:tracking-[0.2em]">
            Enter your Order Number (e.g. GG-2026-01001) to view live delivery updates.
          </p>

          <form onSubmit={handleSubmit} className="max-w-xl mx-auto pt-4 sm:pt-8">
            <div className="flex flex-col sm:flex-row gap-2.5 sm:relative">
              <input
                type="text"
                placeholder="Order Number (e.g. GG-2026-01001)"
                className="w-full h-13 sm:h-16 bg-white/5 border-2 border-white/20 rounded-2xl px-5 sm:pl-6 sm:pr-36 text-white text-base sm:text-lg font-mono outline-none focus:border-gold focus:bg-white/10 transition-all text-center sm:text-left"
                value={orderIdInput}
                onChange={(e) => setOrderIdInput(e.target.value)}
              />
              <button
                type="submit"
                disabled={loading}
                className="sm:absolute sm:right-2 sm:top-2 sm:bottom-2 h-12 sm:h-auto px-6 sm:px-8 bg-gold text-burgundy font-black uppercase tracking-widest rounded-xl hover:bg-white transition-all disabled:opacity-50 text-xs sm:text-sm"
              >
                {loading ? 'Searching...' : 'Track'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-3 sm:px-6 lg:px-8">
        <AnimatePresence mode="wait">
          {error && (
            <motion.div
              key="error"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="p-6 sm:p-8 bg-white border border-red-100 rounded-2xl sm:rounded-[40px] text-center shadow-xl space-y-4"
            >
              {needsAuth && (
                <div className="w-12 h-12 rounded-2xl bg-cream-dark border border-gold-light flex items-center justify-center mx-auto text-burgundy">
                  <Lock className="w-5 h-5" />
                </div>
              )}
              <p className="text-red-600 font-bold text-sm sm:text-base">{error}</p>
              {needsAuth && !user && (
                <Link to="/login" className="btn-primary inline-flex px-6 py-2.5 text-xs">
                  Sign In to Track Orders
                </Link>
              )}
            </motion.div>
          )}

          {order && (
            <motion.div
              key="order"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-8 sm:space-y-12"
            >
              <div className="bg-white border border-gold-light rounded-2xl sm:rounded-[40px] p-5 sm:p-8 md:p-12 shadow-2xl shadow-burgundy/5 relative overflow-hidden">
                <div className="hidden sm:block absolute top-0 right-0 p-8 opacity-[0.03]">
                  <Gift className="w-64 h-64 rotate-12" />
                </div>

                <div className="flex flex-col md:flex-row justify-between gap-6 sm:gap-12 relative z-10">
                  <div className="space-y-2 min-w-0">
                    <span className="text-[10px] font-black uppercase tracking-[0.4em] text-gold">
                      Order Record
                    </span>
                    <h2 className="text-xl sm:text-3xl font-serif font-black text-burgundy break-all">
                      {order.orderNumber || `#${order.id}`}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-text-main/60 text-xs font-bold uppercase">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3 h-3 shrink-0" /> Ordered on{' '}
                        {new Date(order.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                        })}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-cream-dark text-burgundy border border-gold-light text-[10px]">
                        {order.paymentMethod === 'UPI' ? 'UPI' : 'Cash on Delivery'}
                      </span>
                      {order.paymentStatus === 'pending_verification' && (
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px]">
                          Pending Verification
                        </span>
                      )}
                      {order.paymentStatus === 'pending' && (
                        <span className="px-2.5 py-0.5 rounded-full bg-stone-100 text-stone-700 border border-stone-200 text-[10px]">
                          Payment Pending
                        </span>
                      )}
                      {order.paymentStatus === 'paid' && (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px]">
                          Payment Paid
                        </span>
                      )}
                      {(order.paymentStatus === 'rejected' || order.paymentStatus === 'failed') && (
                        <span className="px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[10px]">
                          {order.paymentStatus === 'failed' ? 'Payment Failed' : 'Payment Rejected'}
                        </span>
                      )}
                      {order.paymentStatus === 'refunded' && (
                        <span className="px-2.5 py-0.5 rounded-full bg-stone-100 text-stone-700 border border-stone-300 text-[10px]">
                          Refunded
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-left md:text-right space-y-1 shrink-0">
                    <p className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                      {order.status === 'delivered' ? 'Delivered' : 'Estimated Arrival'}
                    </p>
                    <p className="text-xl sm:text-2xl font-serif font-black text-burgundy">
                      {order.deliveredAt
                        ? new Date(order.deliveredAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })
                        : order.deliveryDate
                          ? new Date(order.deliveryDate).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })
                          : '2–4 Business Days'}
                    </p>
                    {(order.courierName || order.trackingNumber) && (
                      <div className="text-xs text-stone-600 pt-1 flex flex-wrap md:justify-end items-center gap-2">
                        {order.courierName && <span className="font-bold">{order.courierName}</span>}
                        {order.trackingNumber && (
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyToClipboardSafely(order.trackingNumber!);
                              showToast(
                                ok ? 'Tracking number copied' : 'Could not copy tracking number.',
                                ok ? 'success' : 'error'
                              );
                            }}
                            className="inline-flex items-center gap-1 font-mono bg-cream-dark px-2 py-0.5 rounded border border-gold-light text-burgundy"
                          >
                            <span>{order.trackingNumber}</span>
                            <Copy className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {order.adminPaymentNote && (
                  <div className="mt-6 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                    <div>
                      <span className="font-black uppercase tracking-wider text-[10px] block">
                        Store Note
                      </span>
                      <span>{order.adminPaymentNote}</span>
                    </div>
                  </div>
                )}

                {/* Progress Steps or Cancelled Banner */}
                {order.status === 'cancelled' ? (
                  <div className="mt-8 p-5 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-3">
                    <XCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-serif font-bold text-base text-red-900">
                        Order Cancelled
                      </p>
                      <p className="text-xs text-red-800 mt-0.5">
                        {order.paymentStatus === 'rejected' || order.paymentStatus === 'failed'
                          ? 'This order was cancelled after payment verification. Any redeemed loyalty points have been restored to your balance.'
                          : 'This order has been cancelled. Contact our concierge if you have questions.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="mt-10 sm:mt-16 relative">
                    <div className="absolute top-6 left-0 right-0 h-1 bg-cream-dark rounded-full hidden lg:block">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${(activeIdx / (STEPS.length - 1)) * 100}%` }}
                        className="h-full bg-burgundy rounded-full shadow-[0_0_20px_rgba(74,14,14,0.3)]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-5 relative z-10">
                      {STEPS.map((step, idx) => {
                        const done = idx <= activeIdx;
                        const StepIcon = step.icon;
                        return (
                          <div
                            key={step.key}
                            className="flex lg:flex-col items-center gap-3.5 lg:text-center"
                          >
                            <div
                              className={`w-12 h-12 rounded-2xl flex items-center justify-center border-2 transition-all shrink-0 ${
                                done
                                  ? 'bg-burgundy border-burgundy text-gold shadow-lg'
                                  : 'bg-white border-gold-light text-stone-300'
                              }`}
                            >
                              <StepIcon className="w-5 h-5" />
                            </div>
                            <div>
                              <p
                                className={`text-xs font-black uppercase tracking-wider ${
                                  done ? 'text-burgundy' : 'text-stone-400'
                                }`}
                              >
                                {step.label}
                              </p>
                              <p className="text-[11px] text-stone-500 mt-0.5">{step.desc}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Status Timeline History */}
                {order.statusHistory && order.statusHistory.length > 0 && (
                  <div className="mt-10 pt-8 border-t border-gold-light/50 space-y-4">
                    <h3 className="text-xs font-black uppercase tracking-widest text-burgundy">
                      Order Activity Timeline
                    </h3>
                    <div className="space-y-2.5">
                      {order.statusHistory.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-2xl bg-cream-dark/60 border border-gold-light/50 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-black uppercase text-burgundy">
                                {formatStatusLabel(entry.newStatus)}
                              </span>
                              {entry.location && (
                                <span className="text-[11px] text-stone-500">
                                  • {entry.location}
                                </span>
                              )}
                            </div>
                            {entry.note && <p className="text-stone-600">{entry.note}</p>}
                          </div>
                          <span className="text-[11px] font-mono text-stone-500 shrink-0">
                            {new Date(entry.createdAt).toLocaleString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Delivery Details + Items */}
                <div className="mt-10 pt-8 border-t border-gold-light/50 grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="bg-cream-dark/60 p-5 rounded-2xl border border-gold-light/50 space-y-2">
                    <h4 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-burgundy">
                      <MapPin className="w-3.5 h-3.5 text-gold" /> Delivery Address
                    </h4>
                    <p className="font-bold text-sm text-burgundy">{order.shipping?.fullName}</p>
                    <p className="text-xs text-stone-600">
                      {order.shipping?.address}, {order.shipping?.city}
                      {order.shippingState ? `, ${order.shippingState}` : ''} -{' '}
                      {order.shipping?.zipCode}
                    </p>
                    <p className="text-xs font-mono text-stone-600">{order.shipping?.phone}</p>
                  </div>

                  <div className="bg-cream-dark/60 p-5 rounded-2xl border border-gold-light/50 space-y-3">
                    <div className="flex justify-between items-center">
                      <h4 className="text-[10px] font-black uppercase tracking-widest text-burgundy">
                        Items ({order.items.length})
                      </h4>
                      <span className="font-sans font-black text-sm text-burgundy tabular-nums">
                        {formatINR(order.subtotal)}
                      </span>
                    </div>
                    <div className="space-y-1.5 text-xs text-stone-700">
                      {order.items.map((it, idx) => (
                        <div key={idx} className="flex justify-between gap-2">
                          <span className="truncate">
                            {it.quantity}× {it.name}
                          </span>
                          <span className="font-sans font-bold tabular-nums shrink-0">
                            {formatINR(it.price * (it.quantity || 1))}
                          </span>
                        </div>
                      ))}
                      {order.originalSubtotal !== undefined &&
                        order.originalSubtotal !== order.subtotal && (
                          <div className="flex justify-between text-stone-500 pt-1">
                            <span>Items Subtotal</span>
                            <span className="font-sans font-bold tabular-nums">
                              {formatINR(order.originalSubtotal)}
                            </span>
                          </div>
                        )}
                      {order.pointsDiscount && order.pointsDiscount > 0 ? (
                        <div className="flex justify-between text-emerald-700">
                          <span>Loyalty Discount</span>
                          <span className="font-sans font-bold tabular-nums">
                            -{formatINR(order.pointsDiscount)}
                          </span>
                        </div>
                      ) : null}
                      <div className="flex justify-between text-stone-600">
                        <span>Delivery Charges</span>
                        <span className="font-sans font-bold text-emerald-700">FREE (₹0)</span>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-gold-light/50 font-bold text-burgundy">
                        <span>Order Total</span>
                        <span className="font-sans font-black tabular-nums">
                          {formatINR(order.subtotal)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
