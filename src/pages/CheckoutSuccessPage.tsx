import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  MessageCircle,
  Package,
  Phone,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { STORE_INFO } from '../data/storeConfig';
import { db } from '../lib/firebase';
import { Order } from '../types/store';
import { formatINR } from '../utils/formatters';

export const CheckoutSuccessPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const sessionId = searchParams.get('session_id') || '';
  const orderId = searchParams.get('order_id') || '';

  const { user, loading: authLoading } = useAuth();
  const { clearCart } = useCart();

  const [order, setOrder] = useState<Order | null>(null);
  const [verifying, setVerifying] = useState(true);
  const [paymentVerified, setPaymentVerified] = useState(false);
  const [verificationError, setVerificationError] = useState('');

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    const verify = async () => {
      try {
        if (!sessionId || !orderId) {
          if (active) {
            setVerificationError('Missing payment session or order reference.');
            setVerifying(false);
          }
          return;
        }

        const res = await fetch(
          `/api/stripe/verify-session?session_id=${encodeURIComponent(sessionId)}&order_id=${encodeURIComponent(orderId)}`
        );
        const data = await res.json();

        if (!res.ok || !data?.paid) {
          if (active) {
            setPaymentVerified(false);
            setVerificationError(
              data?.error || 'Payment could not be verified with Stripe yet. Please check your order status or contact support.'
            );
          }
        } else {
          if (active) setPaymentVerified(true);
          clearCart();
        }

        if (orderId && user?.uid) {
          const orderRef = doc(db, 'orders', orderId);
          const snap = await getDoc(orderRef);
          if (snap.exists() && active) {
            setOrder({ id: snap.id, ...(snap.data() as Omit<Order, 'id'>) });
          }
        }
      } catch (err) {
        console.error('Success verification error:', err);
        if (active) {
          setPaymentVerified(false);
          setVerificationError('Unable to verify Stripe payment status.');
        }
      } finally {
        if (active) setVerifying(false);
      }
    };

    verify();
    return () => {
      active = false;
    };
  }, [sessionId, orderId, user?.uid, authLoading, clearCart]);

  if (verifying) {
    return (
      <div className="min-h-screen bg-cream flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Loader2 className="w-10 h-10 animate-spin text-burgundy" />
        <p className="text-sm font-bold text-burgundy uppercase tracking-widest">
          Verifying Payment with Stripe...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cream py-12 md:py-20">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-3xl border border-gold-light/80 p-6 sm:p-10 lg:p-12 shadow-xl shadow-burgundy/5 text-center space-y-8"
        >
          <div
            className={`w-24 h-24 sm:w-28 sm:h-28 rounded-full flex items-center justify-center mx-auto border-2 shadow-inner ${
              paymentVerified
                ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                : 'bg-amber-50 text-amber-600 border-amber-200'
            }`}
          >
            {paymentVerified ? (
              <CheckCircle2 className="w-14 h-14 sm:w-16 sm:h-16" />
            ) : (
              <AlertTriangle className="w-14 h-14 sm:w-16 sm:h-16" />
            )}
          </div>

          <div className="space-y-3">
            <div
              className={`inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${
                paymentVerified
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {paymentVerified ? (
                <>
                  <CreditCard className="w-3.5 h-3.5" /> Stripe Payment Verified
                </>
              ) : (
                <>
                  <Clock className="w-3.5 h-3.5" /> Payment Unverified
                </>
              )}
            </div>
            <h1 className="text-3xl sm:text-5xl font-serif font-black text-burgundy tracking-tight">
              {paymentVerified ? 'Payment Successful!' : 'Payment Verification Pending'}
            </h1>
            <p className="text-stone-600 text-sm sm:text-base max-w-lg mx-auto">
              {paymentVerified ? (
                <>
                  Your gift order <strong className="font-mono text-burgundy">#{orderId}</strong> is
                  confirmed and now entering our artisanal preparation wing.
                </>
              ) : (
                verificationError ||
                `We could not verify payment for order #${orderId}. If your card was charged, please contact support with your Order ID.`
              )}
            </p>
          </div>

          {order && (
            <div className="bg-cream-dark rounded-2xl p-6 border border-gold-light/60 text-left space-y-4">
              <div className="flex justify-between items-center pb-3 border-b border-gold-light/40">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-500">
                  Order Amount
                </span>
                <span className="font-mono text-xl sm:text-2xl font-black text-burgundy">
                  {formatINR(order.subtotal || 0)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-sm">
                <div>
                  <span className="text-stone-500 block uppercase font-bold text-[10px] tracking-wider">
                    Recipient Name
                  </span>
                  <p className="font-bold text-stone-900 mt-0.5">{order.shipping?.fullName || '—'}</p>
                </div>
                <div>
                  <span className="text-stone-500 block uppercase font-bold text-[10px] tracking-wider">
                    Delivery Destination
                  </span>
                  <p className="font-medium text-stone-800 mt-0.5 truncate">
                    {order.shipping?.city ? `${order.shipping.city}, ${order.shipping.zipCode}` : 'India'}
                  </p>
                </div>
                <div>
                  <span className="text-stone-500 block uppercase font-bold text-[10px] tracking-wider">
                    Estimated Delivery
                  </span>
                  <p className="font-bold text-burgundy mt-0.5">
                    {order.deliveryDate || 'Within 2–4 Business Days'}
                  </p>
                </div>
                <div>
                  <span className="text-stone-500 block uppercase font-bold text-[10px] tracking-wider">
                    Payment Method
                  </span>
                  <p className="font-bold text-emerald-700 mt-0.5 flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5" /> Stripe Secure Checkout
                  </p>
                </div>
              </div>
            </div>
          )}

          {order &&
            ((order.pointsEarned && order.pointsEarned > 0) ||
              (order.pointsRedeemed && order.pointsRedeemed > 0)) && (
              <div className="p-4 rounded-2xl bg-gradient-to-r from-burgundy to-[#2c0707] text-white flex flex-col sm:flex-row items-center justify-between gap-3 text-left">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                    <Award className="w-5 h-5 text-gold" />
                  </div>
                  <div>
                    <p className="text-[11px] font-black uppercase tracking-wider text-gold">
                      Loyalty Rewards
                    </p>
                    <p className="text-xs sm:text-sm font-bold">
                      {order.pointsEarned && order.pointsEarned > 0 &&
                        (order.loyaltyProcessed
                          ? `+${order.pointsEarned} points credited`
                          : `+${order.pointsEarned} points queued (credited upon verification)`)}
                      {order.pointsEarned &&
                        order.pointsEarned > 0 &&
                        order.pointsRedeemed &&
                        order.pointsRedeemed > 0 &&
                        ' • '}
                      {order.pointsRedeemed &&
                        order.pointsRedeemed > 0 &&
                        `${order.pointsRedeemed} points redeemed`}
                    </p>
                  </div>
                </div>
                <Link
                  to="/profile"
                  className="px-3.5 py-2 rounded-xl bg-gold text-burgundy text-xs font-bold whitespace-nowrap hover:bg-gold-light transition-colors"
                >
                  View My Points →
                </Link>
              </div>
            )}

          <div className="p-4 rounded-2xl bg-cream border border-gold-light/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-700">
            <div className="flex items-center gap-2">
              <Phone className="w-4 h-4 text-burgundy shrink-0" />
              <span>
                Need order adjustments? Call or WhatsApp{' '}
                <strong className="font-sans font-bold tracking-wide tabular-nums text-burgundy">
                  {STORE_INFO.phone.display}
                </strong>
              </span>
            </div>
            <a
              href={STORE_INFO.socialLinks.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] text-white font-bold hover:bg-[#1ebd5b] transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 fill-current" /> WhatsApp Concierge
            </a>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
            <Link
              to={`/track-order?orderId=${encodeURIComponent(orderId)}`}
              className="w-full sm:w-auto px-8 py-3.5 bg-burgundy hover:bg-burgundy-light text-white font-bold text-sm rounded-xl transition-all flex items-center justify-center gap-2 shadow-sm active:scale-95"
            >
              <Package className="w-4 h-4 text-gold" />
              Track My Gift
            </Link>
            <Link
              to="/shop"
              className="w-full sm:w-auto px-8 py-3.5 bg-white border border-gold-light hover:bg-cream-dark text-burgundy font-bold text-sm rounded-xl transition-all flex items-center justify-center gap-2 active:scale-95"
            >
              Continue Exploring
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
