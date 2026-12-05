import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Image as ImageIcon,
  Info,
  Loader2,
  MessageCircle,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { collection, doc } from 'firebase/firestore';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useToast } from '../contexts/ToastContext';
import { STORE_INFO } from '../data/storeConfig';
import { db } from '../lib/firebase';
import {
  buildUpiDeepLink,
  copyToClipboardSafely,
  DEFAULT_PAYMENT_SETTINGS,
  getPaymentSettings,
  isBankTransferConfigured,
  MAX_PROOF_SIZE_BYTES,
  subscribePaymentSettings,
  UPI_ID_REGEX,
  uploadPaymentScreenshot,
  validateUpiId,
  validateUtrNumber,
} from '../services/paymentService';
import { fetchProductByIdFromSupabase } from '../services/productService';
import {
  getShippingSettings,
  useShippingConfig,
} from '../services/shippingService';
import { PaymentMethodType, PaymentSettings } from '../types/store';
import {
  extractErrorMessage,
  formatINR,
} from '../utils/formatters';
import {
  cleanPincode,
  isValidIndianPincode,
  resolveShippingQuote,
} from '../utils/shipping';
import {
  evaluateCheckoutOffer,
  releaseCheckoutOffer,
  reserveCheckoutOffer,
} from '../services/occasionMarketingService';
import type { CheckoutOfferQuote } from '../types/marketing';
import {
  calculatePointsEarned,
  LOYALTY_CONFIG,
  submitOrderWithLoyaltyRedemption,
} from '../utils/loyalty';

export const CheckoutPage: React.FC = () => {
  const { items, subtotal, clearCart, refreshCart } = useCart();
  const { user, loyaltyPoints, signInWithGoogle, occasionProfile } = useAuth();
  const { showToast } = useToast();

  useEffect(() => {
    void refreshCart();
  }, [refreshCart]);

  const [step, setStep] = useState<'shipping' | 'payment' | 'confirmation'>('shipping');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [draftOrderId, setDraftOrderId] = useState<string>(() => doc(collection(db, 'orders')).id);
  const createdStripeOrderRef = useRef<{ orderId: string; total: number } | null>(null);
  const [orderId, setOrderId] = useState('');
  const [confirmedTotal, setConfirmedTotal] = useState(0);
  const [confirmedItemsSubtotal, setConfirmedItemsSubtotal] = useState(0);
  const [confirmedDiscount, setConfirmedDiscount] = useState(0);
  const [confirmedOccasionDiscount, setConfirmedOccasionDiscount] = useState(0);
  const [confirmedMethod, setConfirmedMethod] = useState<PaymentMethodType>('STRIPE');
  const [confirmedPaidTo, setConfirmedPaidTo] = useState<'primary' | 'alternate' | undefined>(
    undefined
  );
  const [confirmedUtr, setConfirmedUtr] = useState('');
  const [upiTarget, setUpiTarget] = useState<'primary' | 'alternate'>('primary');

  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings>(DEFAULT_PAYMENT_SETTINGS);
  const { settings: shippingSettings, pincode: savedPincode, updatePincode } = useShippingConfig();
  const [utrNumber, setUtrNumber] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState('');
  const [uploadingScreenshot, setUploadingScreenshot] = useState(false);

  const [pointsToRedeem, setPointsToRedeem] = useState(0);
  const [loyaltySummary, setLoyaltySummary] = useState({ redeemed: 0, earned: 0 });
  const [occasionQuote, setOccasionQuote] = useState<CheckoutOfferQuote | null>(null);
  const [checkingOccasionOffer, setCheckingOccasionOffer] = useState(false);

  const [form, setForm] = useState({
    fullName: occasionProfile?.fullName || user?.displayName || '',
    email: occasionProfile?.email || user?.email || '',
    address: '',
    city: '',
    zipCode: savedPincode || '',
    phone: occasionProfile?.phone || '',
    paymentMethod: 'UPI' as PaymentMethodType,
  });

  useEffect(() => {
    const unsub = subscribePaymentSettings(
      (settings) => setPaymentSettings(settings),
      () => {
        // Fallback to defaults silently if network hiccups
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (user || occasionProfile) {
      setForm((prev) => ({
        ...prev,
        fullName: prev.fullName || occasionProfile?.fullName || user?.displayName || '',
        email: prev.email || occasionProfile?.email || user?.email || '',
        phone: prev.phone || occasionProfile?.phone || '',
      }));
    }
  }, [user, occasionProfile]);

  // Automatically evaluate active personalized occasion offers on the server (no coupon code needed)
  const cartSignature = useMemo(
    () => items.map((it) => `${it.id}:${it.quantity}:${it.price}`).sort().join('|'),
    [items]
  );

  useEffect(() => {
    if (!user?.uid || items.length === 0 || step === 'confirmation') {
      setOccasionQuote(null);
      return;
    }
    let active = true;
    setCheckingOccasionOffer(true);
    evaluateCheckoutOffer(items.map((it) => ({ id: it.id, quantity: it.quantity })))
      .then((quote) => {
        if (active) {
          setOccasionQuote(quote?.applied ? quote : null);
        }
      })
      .catch(() => {
        if (active) setOccasionQuote(null);
      })
      .finally(() => {
        if (active) setCheckingOccasionOffer(false);
      });
    return () => {
      active = false;
    };
  }, [user?.uid, cartSignature, step]);

  const enabledMethods = useMemo<PaymentMethodType[]>(() => {
    const list: PaymentMethodType[] = [];
    if (paymentSettings.enableUpi) list.push('UPI');
    if (paymentSettings.enableBankTransfer) list.push('BANK_TRANSFER');
    if (paymentSettings.enableStripe) list.push('STRIPE');
    return list;
  }, [paymentSettings]);

  useEffect(() => {
    if (enabledMethods.length > 0 && !enabledMethods.includes(form.paymentMethod)) {
      setForm((prev) => ({ ...prev, paymentMethod: enabledMethods[0] }));
      setUpiTarget('primary');
    }
  }, [enabledMethods, form.paymentMethod]);

  const trimmedSecondaryUpi = (paymentSettings.secondaryUpiId || '').trim();
  const hasValidSecondaryUpi = Boolean(
    trimmedSecondaryUpi && UPI_ID_REGEX.test(trimmedSecondaryUpi)
  );

  useEffect(() => {
    if (upiTarget === 'alternate' && !hasValidSecondaryUpi) {
      setUpiTarget('primary');
    }
  }, [upiTarget, hasValidSecondaryUpi]);

  useEffect(() => {
    return () => {
      if (screenshotPreview && screenshotPreview.startsWith('blob:')) {
        URL.revokeObjectURL(screenshotPreview);
      }
    };
  }, [screenshotPreview]);

  const shippingQuote = useMemo(
    () => resolveShippingQuote(subtotal, shippingSettings, form.zipCode || savedPincode),
    [subtotal, shippingSettings, form.zipCode, savedPincode]
  );
  const originalTotal = subtotal;
  const occasionDiscount = occasionQuote?.applied ? Math.max(0, Number(occasionQuote.discountAmount || 0)) : 0;
  const totalAfterOccasion = Math.max(0, Math.round((originalTotal - occasionDiscount) * 100) / 100);
  // Keep minimum ₹1.00 payable online so UPI QR, Bank Transfer, and Stripe amounts are always valid
  const maxRedeemable =
    totalAfterOccasion >= LOYALTY_CONFIG.MIN_REDEEM_POINTS + 1
      ? Math.max(0, Math.min(loyaltyPoints, Math.floor(totalAfterOccasion) - 1))
      : 0;

  useEffect(() => {
    setPointsToRedeem((prev) => {
      if (prev === 0) return 0;
      if (maxRedeemable < LOYALTY_CONFIG.MIN_REDEEM_POINTS) return 0;
      return Math.min(prev, maxRedeemable);
    });
  }, [maxRedeemable]);

  const pointsDiscount = pointsToRedeem * LOYALTY_CONFIG.POINT_VALUE_INR;
  const finalTotal = Math.max(0, Math.round((totalAfterOccasion - pointsDiscount) * 100) / 100);
  const pointsEarned = user ? calculatePointsEarned(finalTotal) : 0;

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    if (name === 'zipCode') {
      const cleaned = cleanPincode(value);
      setForm((prev) => ({ ...prev, zipCode: cleaned }));
      if (isValidIndianPincode(cleaned)) {
        updatePincode(cleaned);
      }
      return;
    }
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const copyText = async (value: string, label: string) => {
    if (!value) return;
    const ok = await copyToClipboardSafely(value);
    if (ok) {
      showToast(`${label} copied`);
    } else {
      showToast(`Could not copy automatically — please copy ${label} manually.`, 'error');
    }
  };

  const handleScreenshotChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      showToast('Please choose a PNG, JPG, or WebP screenshot.', 'error');
      return;
    }
    if (file.size > MAX_PROOF_SIZE_BYTES) {
      showToast('Screenshot must be 5 MB or smaller.', 'error');
      return;
    }

    if (screenshotPreview && screenshotPreview.startsWith('blob:')) {
      URL.revokeObjectURL(screenshotPreview);
    }
    setScreenshotFile(file);
    setScreenshotPreview(URL.createObjectURL(file));
  };

  const clearScreenshot = () => {
    if (screenshotPreview && screenshotPreview.startsWith('blob:')) {
      URL.revokeObjectURL(screenshotPreview);
    }
    setScreenshotFile(null);
    setScreenshotPreview('');
  };

  const validateShipping = () => {
    if (!form.fullName.trim()) {
      showToast('Please enter recipient full name', 'error');
      return false;
    }
    if (!form.email.trim() || !form.email.includes('@')) {
      showToast('Please enter a valid email address', 'error');
      return false;
    }
    if (!form.address.trim()) {
      showToast('Please enter street delivery address', 'error');
      return false;
    }
    if (!form.city.trim()) {
      showToast('Please enter delivery city', 'error');
      return false;
    }
    if (!isValidIndianPincode(form.zipCode)) {
      showToast('Please enter a valid 6-digit Indian pincode', 'error');
      return false;
    }
    if (form.phone.replace(/\D/g, '').length < 10) {
      showToast('Please enter a valid 10-digit phone number', 'error');
      return false;
    }
    return true;
  };

  if (items.length === 0 && step !== 'confirmation') {
    return (
      <div className="max-w-3xl mx-auto px-4 py-24 text-center space-y-5">
        <h1 className="text-3xl font-serif font-black text-burgundy">Your Bag is Empty</h1>
        <p className="text-sm text-stone-600">Add a handcrafted gift to your bag before checkout.</p>
        <Link to="/shop" className="btn-primary inline-flex px-8 py-3 text-sm">
          Explore Gifts
        </Link>
      </div>
    );
  }

  if (step === 'confirmation') {
    const isVerificationOrder = confirmedMethod === 'UPI' || confirmedMethod === 'BANK_TRANSFER';

    return (
      <div className="min-h-screen bg-cream py-12 sm:py-20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-3xl border border-gold-light/80 p-6 sm:p-10 lg:p-12 shadow-xl shadow-burgundy/5 text-center space-y-8"
          >
            <div
              className={`w-24 h-24 rounded-full flex items-center justify-center mx-auto border-2 ${
                isVerificationOrder
                  ? 'bg-amber-50 text-amber-600 border-amber-200'
                  : 'bg-emerald-50 text-emerald-600 border-emerald-200'
              }`}
            >
              {isVerificationOrder ? (
                <Clock className="w-12 h-12" />
              ) : (
                <CheckCircle2 className="w-12 h-12" />
              )}
            </div>

            <div className="space-y-2">
              <span
                className={`inline-block px-3.5 py-1 rounded-full text-xs font-black uppercase tracking-widest ${
                  isVerificationOrder
                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                    : 'bg-gold/20 text-burgundy'
                }`}
              >
                {isVerificationOrder ? 'Pending verification' : 'Order Confirmed'}
              </span>
              <h1 className="text-3xl sm:text-5xl font-serif font-black text-burgundy">
                {isVerificationOrder ? 'Payment Submitted!' : 'Thank You for Gifting!'}
              </h1>
              <p className="text-sm sm:text-base text-stone-600 max-w-lg mx-auto">
                {isVerificationOrder ? (
                  <>
                    Your order <strong className="font-mono text-burgundy">#{orderId}</strong> has
                    been saved with status <strong>Pending verification</strong>. We will verify UTR{' '}
                    <strong className="font-mono text-burgundy">{confirmedUtr}</strong> shortly.
                  </>
                ) : (
                  <>
                    Your order <strong className="font-mono text-burgundy">#{orderId}</strong> has
                    been received and is being prepared at our Andheri East, Mumbai studio.
                  </>
                )}
              </p>
            </div>

            <div className="bg-cream-dark rounded-2xl p-5 sm:p-6 border border-gold-light/60 text-left space-y-3 text-xs sm:text-sm">
              <div className="space-y-1.5 pb-3 border-b border-gold-light/40">
                <div className="flex justify-between text-xs text-stone-600">
                  <span>Items Subtotal</span>
                  <span className="font-sans font-bold text-burgundy tabular-nums">
                    {formatINR(confirmedItemsSubtotal)}
                  </span>
                </div>
                {confirmedOccasionDiscount > 0 && (
                  <div className="flex justify-between text-xs text-burgundy font-semibold">
                    <span>🎁 Special Occasion Surprise</span>
                    <span className="font-sans font-bold tabular-nums">
                      -{formatINR(confirmedOccasionDiscount)}
                    </span>
                  </div>
                )}
                {confirmedDiscount > 0 && (
                  <div className="flex justify-between text-xs text-emerald-700">
                    <span>Loyalty Points Discount</span>
                    <span className="font-sans font-bold tabular-nums">
                      -{formatINR(confirmedDiscount)}
                    </span>
                  </div>
                )}
              </div>
              <div className="flex justify-between pb-2.5 border-b border-gold-light/40">
                <span className="font-bold uppercase tracking-wider text-stone-500">Total Amount</span>
                <span className="font-sans font-black text-xl text-burgundy tabular-nums">
                  {formatINR(confirmedTotal)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                    Recipient
                  </span>
                  <p className="font-bold text-stone-900">{form.fullName}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                    Payment Method
                  </span>
                  <p className="font-bold text-burgundy">
                    {confirmedMethod === 'BANK_TRANSFER'
                      ? 'Bank Transfer'
                      : confirmedMethod === 'UPI'
                        ? confirmedPaidTo === 'alternate'
                          ? 'UPI (Alternate UPI)'
                          : 'UPI (Primary UPI)'
                        : confirmedMethod}
                  </p>
                </div>
                {confirmedUtr && (
                  <div className="sm:col-span-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                      Submitted UTR / Transaction ID
                    </span>
                    <p className="font-mono font-bold text-burgundy">{confirmedUtr}</p>
                  </div>
                )}
              </div>
            </div>

            {(loyaltySummary.earned > 0 || loyaltySummary.redeemed > 0) && (
              <div className="p-4 rounded-2xl bg-gradient-to-r from-burgundy to-[#2c0707] text-white flex flex-col sm:flex-row items-center justify-between gap-3 text-left">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                    <Award className="w-5 h-5 text-gold" />
                  </div>
                  <div>
                    <p className="text-[11px] font-black uppercase tracking-wider text-gold">
                      Loyalty Rewards Status
                    </p>
                    <p className="text-xs sm:text-sm font-bold">
                      {loyaltySummary.earned > 0 && `+${loyaltySummary.earned} pts queued (credited upon verification)`}
                      {loyaltySummary.earned > 0 && loyaltySummary.redeemed > 0 && ' • '}
                      {loyaltySummary.redeemed > 0 && `${loyaltySummary.redeemed} points redeemed`}
                    </p>
                  </div>
                </div>
                <Link
                  to="/profile"
                  className="px-3.5 py-2 rounded-xl bg-gold text-burgundy text-xs font-bold whitespace-nowrap hover:bg-gold-light"
                >
                  View My Points →
                </Link>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
              {user ? (
                <Link
                  to={`/track-order?orderId=${encodeURIComponent(orderId)}`}
                  className="btn-primary w-full sm:w-auto px-8 py-3.5 text-sm"
                >
                  Track My Order
                </Link>
              ) : (
                <Link to="/profile" className="btn-primary w-full sm:w-auto px-8 py-3.5 text-sm">
                  My Account
                </Link>
              )}
              <Link to="/shop" className="btn-secondary w-full sm:w-auto px-8 py-3.5 text-sm">
                Continue Exploring
              </Link>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  const hasValidPrimaryUpi = !validateUpiId(paymentSettings.upiId || '');
  const bankDetailsReady = isBankTransferConfigured(paymentSettings);

  const upiDeepLink = hasValidPrimaryUpi
    ? buildUpiDeepLink({
        upiId: paymentSettings.upiId,
        payeeName: paymentSettings.payeeName || STORE_INFO.storeName,
        amount: finalTotal,
        note: `Order ${draftOrderId}`,
      })
    : '';

  const alternatePayeeName = paymentSettings.secondaryPayeeName?.trim() || 'Gift Gallery';
  const alternateUpiDeepLink = hasValidSecondaryUpi
    ? buildUpiDeepLink({
        upiId: trimmedSecondaryUpi,
        payeeName: alternatePayeeName,
        amount: finalTotal,
        note: `Order ${draftOrderId}`,
      })
    : '';

  const requiresUtrVerification =
    form.paymentMethod === 'UPI' || form.paymentMethod === 'BANK_TRANSFER';

  const utrValidationError = utrNumber.trim() ? validateUtrNumber(utrNumber) : null;

  const handlePlaceOrder = async () => {
    if (submittingRef.current) return;

    if (!user?.uid) {
      showToast('Please sign in with Google or your account to place an order.', 'error');
      return;
    }

    if (!validateShipping()) {
      setStep('shipping');
      return;
    }

    if (enabledMethods.length === 0) {
      showToast('No payment methods are currently enabled. Please contact support.', 'error');
      return;
    }

    const trimmedUtr = utrNumber.trim();
    if (requiresUtrVerification) {
      const utrErr = validateUtrNumber(trimmedUtr);
      if (utrErr) {
        showToast(utrErr, 'error');
        return;
      }
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      // Re-fetch live payment & shipping settings + re-evaluate personalized offer server-side
      const [liveSettings, liveShippingSettings, freshOfferQuote] = await Promise.all([
        getPaymentSettings(),
        getShippingSettings(),
        evaluateCheckoutOffer(items.map((it) => ({ id: it.id, quantity: it.quantity }))).catch(
          () => null
        ),
      ]);
      setPaymentSettings(liveSettings);
      const activeOffer = freshOfferQuote?.applied ? freshOfferQuote : null;
      setOccasionQuote(activeOffer);

      const liveQuote = resolveShippingQuote(subtotal, liveShippingSettings, form.zipCode);
      const liveOriginalTotal = subtotal;
      const liveOccasionDiscount = activeOffer ? Math.max(0, Number(activeOffer.discountAmount || 0)) : 0;
      const liveFinalTotal = Math.max(
        0,
        Math.round((liveOriginalTotal - liveOccasionDiscount - pointsDiscount) * 100) / 100
      );
      const livePointsEarned = user ? calculatePointsEarned(liveFinalTotal) : 0;

      if (form.paymentMethod === 'UPI') {
        if (!liveSettings.enableUpi) {
          throw new Error('UPI payment is currently disabled. Please choose another payment method.');
        }
        if (upiTarget === 'alternate') {
          const liveSecUpi = (liveSettings.secondaryUpiId || '').trim();
          if (!liveSecUpi || !UPI_ID_REGEX.test(liveSecUpi)) {
            setUpiTarget('primary');
            throw new Error('Alternate UPI option is no longer available. Please select Primary UPI or another payment method.');
          }
        } else if (validateUpiId(liveSettings.upiId || '')) {
          throw new Error('UPI payment configuration changed or is currently unavailable. Please review payment details.');
        }
      } else if (form.paymentMethod === 'BANK_TRANSFER') {
        if (!liveSettings.enableBankTransfer || !isBankTransferConfigured(liveSettings)) {
          throw new Error('Bank transfer details are currently unavailable. Please choose another payment method.');
        }
      } else if (form.paymentMethod === 'STRIPE' && !liveSettings.enableStripe) {
        throw new Error('Card / Stripe checkout is currently disabled. Please select UPI or Bank Transfer.');
      }

      // Verify live product availability, stock, AND live price from Supabase before submitting
      for (const item of items) {
        const liveProduct = await fetchProductByIdFromSupabase(item.id, false);
        if (!liveProduct) {
          await refreshCart();
          throw new Error(`Product "${item.name}" is no longer available.`);
        }
        if (liveProduct.status !== 'active') {
          await refreshCart();
          throw new Error(`Product "${item.name}" is currently unavailable.`);
        }
        const livePrice = Number(liveProduct.price || 0);
        if (!Number.isFinite(livePrice) || livePrice < 1 || Math.abs(livePrice - item.price) > 0.01) {
          await refreshCart();
          throw new Error(
            `Price for "${item.name}" was updated to ${formatINR(livePrice)}. Your bag total has been refreshed—please review before paying.`
          );
        }
        const liveStock = Math.max(0, Number(liveProduct.stock || 0));
        if (liveStock < item.quantity) {
          await refreshCart();
          throw new Error(
            liveStock === 0
              ? `"${item.name}" is out of stock. Please remove it from your bag.`
              : `Only ${liveStock} unit(s) left of "${item.name}".`
          );
        }
      }

      // Reuse already-created pending STRIPE order if user retries Stripe after a transient error;
      // otherwise generate a fresh ID if a prior STRIPE attempt was abandoned for UPI/Bank.
      let targetOrderId = draftOrderId;
      let actualRedeemed = pointsToRedeem;
      let shouldCreateOrder = true;

      if (createdStripeOrderRef.current) {
        if (
          form.paymentMethod === 'STRIPE' &&
          createdStripeOrderRef.current.orderId === draftOrderId &&
          Math.abs(createdStripeOrderRef.current.total - liveFinalTotal) < 0.01
        ) {
          shouldCreateOrder = false;
        } else {
          targetOrderId = doc(collection(db, 'orders')).id;
          setDraftOrderId(targetOrderId);
          createdStripeOrderRef.current = null;
        }
      }

      if (shouldCreateOrder) {
        let uploadedProofUrl = '';
        let uploadedProofId = '';

        if (requiresUtrVerification && screenshotFile) {
          setUploadingScreenshot(true);
          try {
            const uploaded = await uploadPaymentScreenshot(screenshotFile);
            uploadedProofUrl = uploaded.url;
            uploadedProofId = uploaded.proofId || '';
          } finally {
            setUploadingScreenshot(false);
          }
        }

        const orderPayload = {
          userId: user.uid,
          userEmail: form.email.trim(),
          items,
          subtotal: liveFinalTotal,
          originalSubtotal: liveOriginalTotal,
          ...(liveQuote.zone ? { distanceZone: liveQuote.zone } : {}),
          distanceZoneLabel: liveQuote.zoneLabel,
          deliveryTimeline: liveQuote.timeline,
          pointsRedeemed: pointsToRedeem,
          pointsDiscount,
          ...(liveOccasionDiscount > 0 ? { occasionDiscount: liveOccasionDiscount } : {}),
          ...(activeOffer?.primaryOfferId ? { occasionOfferId: activeOffer.primaryOfferId } : {}),
          pointsEarned: livePointsEarned,
          loyaltyProcessed: false,
          shipping: {
            fullName: form.fullName.trim(),
            address: form.address.trim(),
            city: form.city.trim(),
            zipCode: form.zipCode.trim(),
            phone: form.phone.trim(),
            email: form.email.trim(),
          },
          paymentMethod: form.paymentMethod,
          ...(form.paymentMethod === 'UPI' ? { paidTo: upiTarget } : {}),
          paymentStatus: requiresUtrVerification ? 'pending_verification' : 'pending',
          ...(trimmedUtr ? { utrNumber: trimmedUtr } : {}),
          ...(uploadedProofUrl ? { paymentScreenshotUrl: uploadedProofUrl } : {}),
          ...(uploadedProofId ? { paymentScreenshotId: uploadedProofId } : {}),
          status: 'pending',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deliveryDate: new Date(Date.now() + 345600000).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'long',
          }),
        };

        // Reserve the server-verified offer before writing the order; release if order creation fails
        let reservedOffer = false;
        if (activeOffer?.offerToken && liveOccasionDiscount > 0) {
          await reserveCheckoutOffer({
            offerToken: activeOffer.offerToken,
            orderId: targetOrderId,
            items: items.map((it) => ({ id: it.id, quantity: it.quantity })),
          });
          reservedOffer = true;
        }

        try {
          const result = await submitOrderWithLoyaltyRedemption({
            orderId: targetOrderId,
            orderPayload,
            userId: user.uid,
            pointsRedeemed: pointsToRedeem,
          });
          targetOrderId = result.orderId;
          actualRedeemed = result.actualRedeemed;
        } catch (orderErr) {
          if (reservedOffer) {
            await releaseCheckoutOffer(targetOrderId, 'payment_failed');
          }
          throw orderErr;
        }

        if (form.paymentMethod === 'STRIPE') {
          createdStripeOrderRef.current = { orderId: targetOrderId, total: liveFinalTotal };
        }
      }

      setOrderId(targetOrderId);
      setConfirmedTotal(liveFinalTotal);
      setConfirmedItemsSubtotal(subtotal);
      setConfirmedDiscount(pointsDiscount);
      setConfirmedOccasionDiscount(liveOccasionDiscount);
      setConfirmedMethod(form.paymentMethod);
      setConfirmedPaidTo(form.paymentMethod === 'UPI' ? upiTarget : undefined);
      setConfirmedUtr(trimmedUtr);

      if (form.paymentMethod === 'STRIPE') {
        showToast('Initiating secure Stripe checkout...');
        const idToken = await user.getIdToken();
        const res = await fetch('/api/stripe/create-checkout-session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            items: items.map((item) => ({ id: item.id, quantity: item.quantity })),
            orderId: targetOrderId,
            customerEmail: form.email.trim(),
            customerName: form.fullName.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to initiate Stripe payment.');

        if (data.url) {
          window.location.href = data.url;
          return;
        }
        throw new Error('No checkout URL received from payment provider.');
      }

      setLoyaltySummary({ redeemed: actualRedeemed, earned: livePointsEarned });
      setStep('confirmation');
      clearCart();
      showToast(
        requiresUtrVerification
          ? 'Order submitted for payment verification!'
          : 'Order placed successfully!'
      );
    } catch (err: unknown) {
      console.error('Order error:', err);
      showToast(extractErrorMessage(err) || 'Failed to place order. Please try again.', 'error');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-8 sm:py-12 md:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        <div className="lg:col-span-7 space-y-6 sm:space-y-8">
          <div className="space-y-2">
            <Link
              to="/cart"
              className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-stone-500 hover:text-burgundy transition-colors py-1"
            >
              <ArrowLeft className="w-3 h-3" /> Back to Bag
            </Link>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-black text-burgundy uppercase">
              Checkout
            </h1>
            <div className="flex items-center gap-3 sm:gap-4 pt-2 sm:pt-4">
              <div
                className={`flex items-center gap-2 text-xs font-black uppercase tracking-widest ${
                  step === 'shipping' ? 'text-burgundy' : 'text-text-main/30'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${
                    step === 'shipping' ? 'border-burgundy' : 'border-gold-light'
                  }`}
                >
                  1
                </span>
                Shipping
              </div>
              <div className="h-px w-8 bg-gold-light" />
              <div
                className={`flex items-center gap-2 text-xs font-black uppercase tracking-widest ${
                  step === 'payment' ? 'text-burgundy' : 'text-text-main/30'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${
                    step === 'payment' ? 'border-burgundy' : 'border-gold-light'
                  }`}
                >
                  2
                </span>
                Payment
              </div>
            </div>
          </div>

          <AnimatePresence mode="wait">
            {step === 'shipping' ? (
              <motion.div
                key="shipping"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="space-y-5 sm:space-y-8 bg-white p-5 sm:p-8 md:p-12 rounded-2xl sm:rounded-[40px] border border-gold-light shadow-xl shadow-burgundy/5"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                      Full Name
                    </label>
                    <input
                      name="fullName"
                      className="input-field"
                      value={form.fullName}
                      onChange={handleInputChange}
                      placeholder="Receiver's name"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                      Email Address
                    </label>
                    <input
                      name="email"
                      type="email"
                      className="input-field"
                      value={form.email}
                      onChange={handleInputChange}
                      placeholder="For order tracking"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                    Street Address
                  </label>
                  <input
                    name="address"
                    className="input-field"
                    value={form.address}
                    onChange={handleInputChange}
                    placeholder="House no, Street, Area"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                      City
                    </label>
                    <input
                      name="city"
                      className="input-field"
                      value={form.city}
                      onChange={handleInputChange}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                      Pincode
                    </label>
                    <input
                      name="zipCode"
                      maxLength={6}
                      className="input-field"
                      value={form.zipCode}
                      onChange={handleInputChange}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                      Phone Number
                    </label>
                    <input
                      name="phone"
                      maxLength={10}
                      className="input-field"
                      value={form.phone}
                      onChange={handleInputChange}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => validateShipping() && setStep('payment')}
                  className="btn-primary w-full h-12 sm:h-14 text-base sm:text-lg"
                >
                  Continue to Payment
                  <ArrowRight className="w-5 h-5" />
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="payment"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="space-y-6 sm:space-y-8 bg-white p-5 sm:p-8 md:p-10 rounded-2xl sm:rounded-[40px] border border-gold-light shadow-xl shadow-burgundy/5"
              >
                <div className="flex items-center justify-between pb-2 border-b border-gold-light/40">
                  <button
                    type="button"
                    onClick={() => setStep('shipping')}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-burgundy hover:text-gold"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Edit Shipping Details
                  </button>
                  <span className="text-xs text-stone-500">
                    {form.city} • {form.zipCode}
                  </span>
                </div>

                {/* Mobile Price & Delivery Breakdown */}
                <div className="lg:hidden p-4 rounded-2xl bg-cream-dark border border-gold-light/80 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-stone-600">
                      Items ({items.reduce((s, i) => s + i.quantity, 0)})
                    </span>
                    <span className="font-sans font-bold text-burgundy tabular-nums">
                      {formatINR(subtotal)}
                    </span>
                  </div>
                  {pointsDiscount > 0 && (
                    <div className="flex items-center justify-between text-emerald-700">
                      <span className="font-bold">Loyalty Discount</span>
                      <span className="font-sans font-bold tabular-nums">
                        -{formatINR(pointsDiscount)}
                      </span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-gold-light flex items-center justify-between text-sm font-black text-burgundy">
                    <span>Payable Total</span>
                    <span className="font-sans tabular-nums">{formatINR(finalTotal)}</span>
                  </div>
                </div>

                {user && (
                  <div className="p-4 sm:p-6 rounded-2xl bg-gradient-to-r from-cream-dark via-white to-cream-dark border-2 border-gold/50 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-burgundy text-gold flex items-center justify-center shrink-0">
                          <Award className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="font-bold text-burgundy text-sm">Redeem Loyalty Points</p>
                          <p className="text-xs text-stone-600">
                            Available:{' '}
                            <strong className="font-mono text-burgundy">
                              {loyaltyPoints.toLocaleString('en-IN')} pts
                            </strong>{' '}
                            (Worth {formatINR(loyaltyPoints * LOYALTY_CONFIG.POINT_VALUE_INR)})
                          </p>
                        </div>
                      </div>

                      {loyaltyPoints >= LOYALTY_CONFIG.MIN_REDEEM_POINTS && maxRedeemable > 0 ? (
                        <button
                          type="button"
                          onClick={() => setPointsToRedeem(pointsToRedeem > 0 ? 0 : maxRedeemable)}
                          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                            pointsToRedeem > 0
                              ? 'bg-burgundy text-white hover:bg-burgundy-light'
                              : 'bg-gold text-burgundy hover:bg-gold-light'
                          }`}
                        >
                          {pointsToRedeem > 0
                            ? 'Remove Points'
                            : `Apply Max (${maxRedeemable} pts)`}
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold text-stone-500">
                          Min {LOYALTY_CONFIG.MIN_REDEEM_POINTS} pts needed
                        </span>
                      )}
                    </div>

                    {loyaltyPoints >= LOYALTY_CONFIG.MIN_REDEEM_POINTS && maxRedeemable > 0 && (
                      <div className="pt-2 border-t border-gold-light/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <label className="text-xs font-bold text-stone-700">
                            Points to apply:
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={maxRedeemable}
                            value={pointsToRedeem}
                            onChange={(e) => {
                              const next = Math.max(
                                0,
                                Math.min(maxRedeemable, Math.floor(Number(e.target.value) || 0))
                              );
                              setPointsToRedeem(next);
                            }}
                            className="w-24 h-9 px-3 rounded-xl border border-gold-light bg-white font-mono text-sm font-bold text-burgundy outline-none focus:border-burgundy"
                          />
                        </div>
                        <span className="text-xs font-bold text-emerald-700">
                          {pointsToRedeem > 0
                            ? `Instant Savings: -${formatINR(pointsDiscount)}`
                            : `Up to ${formatINR(maxRedeemable)} off available`}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-4">
                  <h3 className="text-lg sm:text-xl font-serif font-bold text-burgundy">
                    Select Payment Method
                  </h3>

                  <div className="grid grid-cols-1 gap-3.5 sm:gap-4">
                    {/* Primary UPI */}
                    {paymentSettings.enableUpi && (
                      <div
                        className={`p-4 sm:p-6 rounded-2xl border-2 transition-all ${
                          form.paymentMethod === 'UPI' && upiTarget === 'primary'
                            ? 'border-burgundy bg-cream-dark shadow-sm ring-1 ring-burgundy/20'
                            : 'border-gold-light hover:border-gold bg-white'
                        }`}
                      >
                        <label className="flex items-center justify-between gap-3 cursor-pointer">
                          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-white rounded-xl flex items-center justify-center text-burgundy shadow-xs border border-gold-light/40 shrink-0">
                              <Smartphone className="w-5 h-5 sm:w-6 sm:h-6 text-burgundy" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-sm sm:text-base text-burgundy">
                                Pay via UPI
                              </p>
                              <p className="text-xs text-text-main/60 mt-0.5 truncate">
                                GPay, PhonePe, Paytm, BHIM • {paymentSettings.upiId}
                              </p>
                            </div>
                          </div>
                          <input
                            type="radio"
                            name="paymentChoice"
                            value="UPI_PRIMARY"
                            checked={form.paymentMethod === 'UPI' && upiTarget === 'primary'}
                            onChange={() => {
                              setForm((prev) => ({ ...prev, paymentMethod: 'UPI' }));
                              setUpiTarget('primary');
                            }}
                            className="w-5 h-5 text-burgundy shrink-0"
                          />
                        </label>

                        {form.paymentMethod === 'UPI' && upiTarget === 'primary' && (
                          <div className="mt-4 pt-4 border-t border-gold-light/60 space-y-5">
                            {hasValidPrimaryUpi ? (
                              <div className="bg-white p-4 sm:p-6 rounded-2xl border border-gold-light/60 space-y-5 text-xs text-stone-700">
                                <div className="grid grid-cols-2 gap-3 pb-3.5 border-b border-gold-light/40 text-left">
                                  <div>
                                    <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 block">
                                      Payee Name
                                    </span>
                                    <p className="font-serif font-bold text-base text-burgundy truncate">
                                      {paymentSettings.payeeName}
                                    </p>
                                  </div>

                                  <div className="text-right">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 block">
                                      Amount to Pay
                                    </span>
                                    <p className="font-mono font-black text-xl text-burgundy">
                                      {formatINR(finalTotal)}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-col gap-4">
                                  {/* Mobile: first button; Desktop: placed below Primary UPI ID */}
                                  <div className="order-1 sm:order-3 flex justify-center">
                                    <a
                                      href={upiDeepLink}
                                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 bg-burgundy text-gold rounded-xl font-bold text-sm sm:text-xs hover:bg-burgundy-light shadow-md shadow-burgundy/15 transition-all"
                                    >
                                      <Smartphone className="w-4 h-4" />
                                      Pay with UPI app
                                    </a>
                                  </div>

                                  {/* UPI QR Code */}
                                  <div className="order-2 sm:order-1 flex flex-col items-center text-center bg-cream-dark/50 rounded-2xl p-4 sm:p-6 border border-gold-light/80">
                                    <div className="bg-white p-3 sm:p-4 rounded-2xl border-2 border-gold-light shadow-sm">
                                      <QRCodeSVG
                                        value={upiDeepLink}
                                        size={200}
                                        level="M"
                                        bgColor="#FFFFFF"
                                        fgColor="#1A0505"
                                        className="w-44 h-44 sm:w-52 sm:h-52"
                                      />
                                    </div>
                                    <p className="mt-3 text-xs sm:text-sm font-bold text-burgundy">
                                      Scan with any UPI app (GPay, PhonePe, Paytm)
                                    </p>
                                    <p className="mt-0.5 text-[11px] font-mono text-stone-500">
                                      Ref: Order {draftOrderId} • {formatINR(finalTotal)}
                                    </p>
                                  </div>

                                  {/* Primary UPI ID + Copy button */}
                                  <div className="order-3 sm:order-2 space-y-2 text-center">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                      Primary UPI ID
                                    </span>
                                    <div className="flex flex-wrap items-center justify-center gap-2">
                                      <span className="font-mono font-bold text-sm text-burgundy bg-cream-dark px-3.5 py-2 rounded-xl border border-gold-light break-all">
                                        {paymentSettings.upiId}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => copyText(paymentSettings.upiId, 'Primary UPI ID')}
                                        className="px-3.5 py-2 rounded-xl bg-cream-dark hover:bg-gold/20 text-burgundy font-bold inline-flex items-center gap-1.5 border border-gold-light transition-colors"
                                      >
                                        <Copy className="w-3.5 h-3.5" /> Copy
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
                                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                                <p>
                                  UPI payment details are temporarily unavailable. Please choose another payment method or contact support.
                                </p>
                              </div>
                            )}

                            {paymentSettings.instructions && (
                              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
                                <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                                <p className="leading-relaxed whitespace-pre-line">
                                  {paymentSettings.instructions}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Alternate UPI (only shown if secondary UPI ID is filled in) */}
                    {paymentSettings.enableUpi && hasValidSecondaryUpi && (
                      <div
                        className={`p-4 sm:p-6 rounded-2xl border-2 transition-all ${
                          form.paymentMethod === 'UPI' && upiTarget === 'alternate'
                            ? 'border-burgundy bg-cream-dark shadow-sm ring-1 ring-burgundy/20'
                            : 'border-gold-light hover:border-gold bg-white'
                        }`}
                      >
                        <label className="flex items-center justify-between gap-3 cursor-pointer">
                          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-white rounded-xl flex items-center justify-center text-burgundy shadow-xs border border-gold-light/40 shrink-0">
                              <Smartphone className="w-5 h-5 sm:w-6 sm:h-6 text-burgundy" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-sm sm:text-base text-burgundy">
                                Pay via alternate UPI
                              </p>
                              <p className="text-xs text-text-main/60 mt-0.5 truncate">
                                GPay, PhonePe, Paytm, BHIM • {trimmedSecondaryUpi}
                              </p>
                            </div>
                          </div>
                          <input
                            type="radio"
                            name="paymentChoice"
                            value="UPI_ALTERNATE"
                            checked={form.paymentMethod === 'UPI' && upiTarget === 'alternate'}
                            onChange={() => {
                              setForm((prev) => ({ ...prev, paymentMethod: 'UPI' }));
                              setUpiTarget('alternate');
                            }}
                            className="w-5 h-5 text-burgundy shrink-0"
                          />
                        </label>

                        {form.paymentMethod === 'UPI' && upiTarget === 'alternate' && (
                          <div className="mt-4 pt-4 border-t border-gold-light/60 space-y-5">
                            <div className="bg-white p-4 sm:p-6 rounded-2xl border border-gold-light/60 space-y-5 text-xs text-stone-700">
                              <div className="grid grid-cols-2 gap-3 pb-3.5 border-b border-gold-light/40 text-left">
                                <div>
                                  <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 block">
                                    Payee Name
                                  </span>
                                  <p className="font-serif font-bold text-base text-burgundy truncate">
                                    {alternatePayeeName}
                                  </p>
                                </div>

                                <div className="text-right">
                                  <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 block">
                                    Amount to Pay
                                  </span>
                                  <p className="font-mono font-black text-xl text-burgundy">
                                    {formatINR(finalTotal)}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-col gap-4">
                                {/* Mobile button */}
                                <div className="md:hidden flex justify-center">
                                  <a
                                    href={alternateUpiDeepLink}
                                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-burgundy text-gold rounded-xl font-bold text-sm hover:bg-burgundy-light shadow-md shadow-burgundy/15 transition-all"
                                  >
                                    <Smartphone className="w-4 h-4" />
                                    Pay with alternate UPI app
                                  </a>
                                </div>

                                {/* Alternate UPI QR Code */}
                                <div className="flex flex-col items-center text-center bg-cream-dark/50 rounded-2xl p-4 sm:p-6 border border-gold-light/80">
                                  <div className="bg-white p-3 sm:p-4 rounded-2xl border-2 border-gold-light shadow-sm">
                                    <QRCodeSVG
                                      value={alternateUpiDeepLink}
                                      size={200}
                                      level="M"
                                      bgColor="#FFFFFF"
                                      fgColor="#1A0505"
                                      className="w-44 h-44 sm:w-52 sm:h-52"
                                    />
                                  </div>
                                  <p className="mt-3 text-xs sm:text-sm font-bold text-burgundy">
                                    Scan with any UPI app (GPay, PhonePe, Paytm)
                                  </p>
                                  <p className="mt-0.5 text-[11px] font-mono text-stone-500">
                                    Ref: Order {draftOrderId} • {formatINR(finalTotal)}
                                  </p>
                                </div>

                                {/* Secondary UPI ID + Copy button */}
                                <div className="space-y-2 text-center">
                                  <span className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                    Alternate UPI ID
                                  </span>
                                  <div className="flex flex-wrap items-center justify-center gap-2">
                                    <span className="font-mono font-bold text-sm text-burgundy bg-cream-dark px-3.5 py-2 rounded-xl border border-gold-light break-all">
                                      {trimmedSecondaryUpi}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        copyText(trimmedSecondaryUpi, 'Alternate UPI ID')
                                      }
                                      className="px-3.5 py-2 rounded-xl bg-cream-dark hover:bg-gold/20 text-burgundy font-bold inline-flex items-center gap-1.5 border border-gold-light transition-colors"
                                    >
                                      <Copy className="w-3.5 h-3.5" /> Copy
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>

                            {paymentSettings.instructions && (
                              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
                                <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                                <p className="leading-relaxed whitespace-pre-line">
                                  {paymentSettings.instructions}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Bank Transfer */}
                    {paymentSettings.enableBankTransfer && (
                      <div
                        className={`p-4 sm:p-6 rounded-2xl border-2 transition-all ${
                          form.paymentMethod === 'BANK_TRANSFER'
                            ? 'border-burgundy bg-cream-dark shadow-sm ring-1 ring-burgundy/20'
                            : 'border-gold-light hover:border-gold bg-white'
                        }`}
                      >
                        <label className="flex items-center justify-between gap-3 cursor-pointer">
                          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-white rounded-xl flex items-center justify-center text-burgundy shadow-xs border border-gold-light/40 shrink-0">
                              <Building2 className="w-5 h-5 sm:w-6 sm:h-6 text-burgundy" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-sm sm:text-base text-burgundy">
                                Direct Bank Transfer (NEFT / IMPS / RTGS)
                              </p>
                              <p className="text-xs text-text-main/60 mt-0.5 truncate">
                                {paymentSettings.bankName || 'Merchant Bank Account'}
                              </p>
                            </div>
                          </div>
                          <input
                            type="radio"
                            name="paymentChoice"
                            value="BANK_TRANSFER"
                            checked={form.paymentMethod === 'BANK_TRANSFER'}
                            onChange={() => {
                              setForm((prev) => ({ ...prev, paymentMethod: 'BANK_TRANSFER' }));
                              setUpiTarget('primary');
                            }}
                            className="w-5 h-5 text-burgundy shrink-0"
                          />
                        </label>

                        {form.paymentMethod === 'BANK_TRANSFER' && (
                          <div className="mt-4 pt-4 border-t border-gold-light/60 space-y-4">
                            {bankDetailsReady ? (
                              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gold-light/60 space-y-3 text-xs">
                                <div className="flex items-center justify-between pb-2 border-b border-gold-light/40">
                                  <span className="font-bold text-burgundy uppercase tracking-wider text-[10px]">
                                    Transfer {formatINR(finalTotal)} to:
                                  </span>
                                  <span className="font-bold text-burgundy">
                                    {paymentSettings.payeeName}
                                  </span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <div className="p-2.5 rounded-xl bg-cream-dark/60 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <span className="text-[10px] font-bold uppercase text-stone-400 block">
                                        Bank Name
                                      </span>
                                      <span className="font-bold text-burgundy truncate block">
                                        {paymentSettings.bankName}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => copyText(paymentSettings.bankName, 'Bank Name')}
                                      className="p-1.5 rounded-lg bg-white border border-gold-light text-burgundy shrink-0"
                                      aria-label="Copy bank name"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                  </div>

                                  <div className="p-2.5 rounded-xl bg-cream-dark/60 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <span className="text-[10px] font-bold uppercase text-stone-400 block">
                                        Account Holder
                                      </span>
                                      <span className="font-bold text-burgundy truncate block">
                                        {paymentSettings.accountHolder}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        copyText(paymentSettings.accountHolder, 'Account Holder')
                                      }
                                      className="p-1.5 rounded-lg bg-white border border-gold-light text-burgundy shrink-0"
                                      aria-label="Copy account holder"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                  </div>

                                  <div className="p-2.5 rounded-xl bg-cream-dark/60 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <span className="text-[10px] font-bold uppercase text-stone-400 block">
                                        Account Number
                                      </span>
                                      <span className="font-mono font-bold text-burgundy break-all">
                                        {paymentSettings.accountNumber}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        copyText(paymentSettings.accountNumber, 'Account Number')
                                      }
                                      className="p-1.5 rounded-lg bg-white border border-gold-light text-burgundy shrink-0"
                                      aria-label="Copy account number"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                  </div>

                                  <div className="p-2.5 rounded-xl bg-cream-dark/60 flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <span className="text-[10px] font-bold uppercase text-stone-400 block">
                                        IFSC Code
                                      </span>
                                      <span className="font-mono font-bold text-burgundy uppercase">
                                        {paymentSettings.ifscCode}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => copyText(paymentSettings.ifscCode, 'IFSC Code')}
                                      className="p-1.5 rounded-lg bg-white border border-gold-light text-burgundy shrink-0"
                                      aria-label="Copy IFSC code"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
                                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                                <p>
                                  Bank transfer details are currently incomplete. Please choose UPI or Stripe to complete payment.
                                </p>
                              </div>
                            )}

                            {paymentSettings.instructions && (
                              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
                                <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                                <p className="leading-relaxed whitespace-pre-line">
                                  {paymentSettings.instructions}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Shared UTR & Screenshot Verification Form for UPI / Bank Transfer */}
                    {requiresUtrVerification && (
                      <div className="p-4 sm:p-6 rounded-2xl bg-cream-dark/70 border-2 border-gold/60 space-y-4">
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-black uppercase tracking-wider text-burgundy">
                              Payment Verification Details
                            </p>
                            {form.paymentMethod === 'UPI' && (
                              <span className="text-[11px] font-mono font-bold text-burgundy bg-white px-2.5 py-0.5 rounded-lg border border-gold-light">
                                Paid to:{' '}
                                {upiTarget === 'alternate'
                                  ? `Alternate (${trimmedSecondaryUpi})`
                                  : `Primary (${paymentSettings.upiId})`}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-stone-600 mt-0.5">
                            After completing payment, submit your UTR / Transaction reference below.
                            Your order will be saved as <strong>Pending verification</strong>.
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-burgundy block">
                            UTR / Transaction Reference ID *
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. 412389123456 or NEFT240114..."
                            value={utrNumber}
                            onChange={(e) => setUtrNumber(e.target.value)}
                            className={`input-field bg-white font-mono text-sm tracking-wider ${
                              utrValidationError ? 'border-red-400' : ''
                            }`}
                            maxLength={40}
                          />
                          {utrValidationError && (
                            <p className="text-[11px] font-bold text-red-600">{utrValidationError}</p>
                          )}
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-burgundy">
                              Payment Screenshot (Optional)
                            </label>
                            <span className="text-[10px] text-stone-500">PNG/JPG/WebP up to 5 MB</span>
                          </div>

                          {screenshotPreview ? (
                            <div className="flex items-center gap-3 p-3 rounded-xl bg-white border border-gold-light">
                              <img
                                src={screenshotPreview}
                                alt="Selected payment screenshot"
                                className="w-16 h-16 rounded-lg object-cover border border-gold-light shrink-0"
                              />
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-bold text-burgundy truncate">
                                  {screenshotFile?.name || 'Payment screenshot'}
                                </p>
                                <p className="text-[10px] text-emerald-700 font-semibold mt-0.5 inline-flex items-center gap-1">
                                  <ImageIcon className="w-3 h-3" /> Ready to upload with order
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={clearScreenshot}
                                className="p-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100"
                                aria-label="Remove screenshot"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <label className="flex items-center justify-center gap-2 p-3.5 rounded-xl border-2 border-dashed border-gold-light hover:border-burgundy bg-white cursor-pointer text-xs font-bold text-burgundy transition-colors">
                              <Upload className="w-4 h-4 text-gold" />
                              <span>Attach Payment Receipt Screenshot</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={handleScreenshotChange}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Stripe */}
                    {paymentSettings.enableStripe && (
                      <div
                        className={`p-4 sm:p-6 rounded-2xl border-2 transition-all ${
                          form.paymentMethod === 'STRIPE'
                            ? 'border-burgundy bg-cream-dark shadow-sm ring-1 ring-burgundy/20'
                            : 'border-gold-light hover:border-gold bg-white'
                        }`}
                      >
                        <label className="flex items-center justify-between gap-3 cursor-pointer">
                          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-white rounded-xl flex items-center justify-center text-burgundy shadow-xs border border-gold-light/40 shrink-0">
                              <CreditCard className="w-5 h-5 sm:w-6 sm:h-6 text-burgundy" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                <p className="font-bold text-sm sm:text-base text-burgundy">
                                  Pay Online with Card / NetBanking
                                </p>
                                <span className="px-2 py-0.5 bg-gold/25 text-burgundy text-[10px] font-black uppercase rounded-full tracking-wider">
                                  Stripe
                                </span>
                              </div>
                              <p className="text-xs text-text-main/60 mt-0.5">
                                Credit/Debit Card (Visa, Mastercard, RuPay, Amex), Apple Pay
                              </p>
                            </div>
                          </div>
                          <input
                            type="radio"
                            name="paymentChoice"
                            value="STRIPE"
                            checked={form.paymentMethod === 'STRIPE'}
                            onChange={() => {
                              setForm((prev) => ({ ...prev, paymentMethod: 'STRIPE' }));
                              setUpiTarget('primary');
                            }}
                            className="w-5 h-5 text-burgundy shrink-0"
                          />
                        </label>
                        {form.paymentMethod === 'STRIPE' && (
                          <div className="mt-4 pt-4 border-t border-gold-light/60 text-xs text-stone-600 space-y-2">
                            <div className="flex items-center gap-2 font-bold text-burgundy">
                              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                              <span>Stripe 256-Bit Encrypted Online Checkout</span>
                            </div>
                            <p className="leading-relaxed text-stone-600">
                              Clicking below opens Stripe&apos;s secure gateway to complete your
                              transaction with card or bank.
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="bg-cream-dark p-4 sm:p-6 rounded-2xl flex items-start gap-3 sm:gap-4">
                  <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6 text-gold shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-xs sm:text-sm font-bold text-burgundy">
                      Secure & Verified Gift Orders
                    </p>
                    <p className="text-xs text-text-main/60 leading-relaxed">
                      Direct UPI and bank transfer payments are quickly verified by our Mumbai
                      studio team against your submitted UTR reference.
                    </p>
                  </div>
                </div>

                {!user ? (
                  <div className="p-4 sm:p-5 rounded-2xl bg-amber-50 border-2 border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-xs sm:text-sm font-bold text-burgundy">
                        Sign In Required to Place &amp; Track Your Order
                      </p>
                      <p className="text-[11px] text-stone-600">
                        Sign in with Google or your Gift Gallery account so your order and payment receipt stay securely linked to you.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await signInWithGoogle();
                            showToast('Signed in! Ready to place order.');
                          } catch {
                            showToast('Google sign-in cancelled or failed.', 'error');
                          }
                        }}
                        className="px-4 py-2.5 rounded-xl bg-burgundy text-gold text-xs font-bold hover:bg-burgundy-light transition-colors"
                      >
                        Sign In with Google
                      </button>
                      <Link
                        to="/login"
                        state={{ from: { pathname: '/checkout' } }}
                        className="px-3.5 py-2.5 rounded-xl bg-white border border-gold-light text-burgundy text-xs font-bold hover:bg-cream-dark"
                      >
                        Email Login
                      </Link>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handlePlaceOrder}
                    disabled={submitting || enabledMethods.length === 0}
                    className="btn-primary w-full h-14 sm:h-16 text-base sm:text-lg flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin" />
                        <span>
                          {uploadingScreenshot
                            ? 'Uploading Payment Screenshot...'
                            : form.paymentMethod === 'STRIPE'
                              ? 'Connecting to Stripe...'
                              : 'Submitting Order...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span>
                          {form.paymentMethod === 'STRIPE'
                            ? `Pay ${formatINR(finalTotal)} with Stripe`
                            : requiresUtrVerification
                              ? `Submit ${formatINR(finalTotal)} Payment for Verification`
                              : `Confirm ${formatINR(finalTotal)} Order`}
                        </span>
                        <ArrowRight className="w-5 h-5" />
                      </>
                    )}
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Order Summary Sidebar */}
        <div className="lg:col-span-5 lg:sticky lg:top-48 space-y-6 sm:space-y-8">
          <div className="bg-white p-5 sm:p-8 rounded-2xl sm:rounded-[40px] border border-gold-light shadow-xl shadow-burgundy/5 space-y-6 sm:space-y-8">
            <h3 className="text-lg font-serif font-bold text-burgundy border-b border-gold-light pb-4 uppercase tracking-wider">
              Order Summary
            </h3>

            <div className="space-y-4 max-h-[40vh] overflow-y-auto no-scrollbar pr-2">
              {items.map((item) => (
                <div key={item.id} className="flex items-center gap-4">
                  <div className="w-16 h-20 rounded-xl overflow-hidden shrink-0 border border-gold-light">
                    <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h5 className="text-sm font-serif font-bold text-burgundy truncate">
                      {item.name}
                    </h5>
                    <p className="text-xs font-semibold text-stone-500 font-sans tabular-nums mt-0.5">
                      {item.quantity} × {formatINR(item.price)}
                    </p>
                  </div>
                  <span className="text-sm font-sans font-bold text-burgundy tabular-nums shrink-0">
                    {formatINR(item.price * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-3.5 pt-6 border-t border-gold-light">
              {checkingOccasionOffer && (
                <div className="p-2.5 rounded-xl bg-cream-dark/70 text-[11px] font-bold text-stone-600 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-burgundy" />
                  Checking for personalized surprises...
                </div>
              )}
              {occasionQuote?.applied && occasionDiscount > 0 && (
                <div className="p-3.5 rounded-2xl bg-gradient-to-r from-burgundy to-[#4a0e0e] text-white border border-gold/40 space-y-1 shadow-sm">
                  <p className="text-xs font-black tracking-wide text-gold">
                    {occasionQuote.badgeText || '🎁 Special Occasion Surprise Applied!'}
                  </p>
                  <p className="text-[11px] text-white/85">
                    Your personalized savings of{' '}
                    <strong className="font-sans text-gold tabular-nums">
                      {formatINR(occasionDiscount)}
                    </strong>{' '}
                    have been automatically applied — no coupon code needed.
                  </p>
                </div>
              )}

              <div className="flex justify-between text-sm">
                <span className="font-bold text-text-main/70">Items Subtotal</span>
                <span className="font-sans font-bold text-burgundy tabular-nums">
                  {formatINR(subtotal)}
                </span>
              </div>
              {occasionDiscount > 0 && (
                <div className="flex justify-between text-sm text-burgundy">
                  <span className="font-bold">🎁 Special Occasion Surprise</span>
                  <span className="font-sans font-black tabular-nums">
                    -{formatINR(occasionDiscount)}
                  </span>
                </div>
              )}
              {pointsDiscount > 0 && (
                <div className="flex justify-between text-sm text-emerald-700">
                  <span className="font-bold">Loyalty Points ({pointsToRedeem} pts)</span>
                  <span className="font-sans font-bold tabular-nums">
                    -{formatINR(pointsDiscount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-lg font-serif font-black text-burgundy pt-3 border-t border-gold-light">
                <span>Total</span>
                <span className="text-xl font-sans font-black tabular-nums">
                  {formatINR(finalTotal)}
                </span>
              </div>

              {user && pointsEarned > 0 && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs text-emerald-800">
                  <span className="flex items-center gap-1.5 font-bold">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    Rewards on this order
                  </span>
                  <span className="font-sans font-black tabular-nums">+{pointsEarned} pts</span>
                </div>
              )}
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-cream-dark border border-gold-light/60 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-stone-700">
              <Phone className="w-4 h-4 text-burgundy shrink-0" />
              <span>
                Need help? Call or WhatsApp{' '}
                <strong className="font-sans font-bold tracking-wide tabular-nums text-burgundy">
                  {STORE_INFO.phone.display}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={STORE_INFO.phone.tel}
                className="p-1.5 rounded-lg bg-burgundy text-white hover:bg-burgundy-light transition-colors"
                title="Call Us"
                aria-label="Call Us"
              >
                <Phone className="w-3.5 h-3.5" />
              </a>
              <a
                href={STORE_INFO.socialLinks.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 rounded-lg bg-[#25D366] text-white hover:bg-[#1ebd5b] transition-colors"
                title="Chat on WhatsApp"
                aria-label="WhatsApp"
              >
                <MessageCircle className="w-3.5 h-3.5 fill-current" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
