import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Banknote,
  CheckCircle2,
  Clock,
  Copy,
  Image as ImageIcon,
  Info,
  Loader2,
  MessageCircle,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useToast } from '../contexts/ToastContext';
import { STORE_INFO } from '../data/storeConfig';
import {
  buildUpiDeepLink,
  copyToClipboardSafely,
  MAX_PROOF_SIZE_BYTES,
  UPI_ID_REGEX,
  uploadPaymentScreenshot,
  validateUpiId,
  validateUtrNumber,
} from '../services/paymentService';
import {
  fetchCustomerProfile,
  fetchStorePaymentSettings,
  placeSecureOrder,
  SecureCheckoutOrderResponse,
  StorePaymentSettingsRow,
} from '../services/supabaseApiService';
import { extractErrorMessage, formatINR } from '../utils/formatters';
import { LOYALTY_CONFIG } from '../utils/loyalty';
import { cleanPincode, isValidIndianPincode } from '../utils/shipping';

const DEFAULT_STORE_PAYMENT_SETTINGS: StorePaymentSettingsRow = {
  id: 'default',
  payee_name: STORE_INFO.storeName,
  primary_upi_id: '',
  secondary_upi_id: '',
  secondary_payee_name: '',
  qr_image_url: '',
  instructions: '',
  enable_upi: false,
  enable_cod: true,
};

export const CheckoutPage: React.FC = () => {
  const { items, subtotal, clearCart, refreshCart } = useCart();
  const { user, signInWithGoogle } = useAuth();
  const { showToast } = useToast();

  useEffect(() => {
    void refreshCart();
  }, [refreshCart]);

  const [step, setStep] = useState<'shipping' | 'payment' | 'confirmation'>('shipping');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const [confirmedOrder, setConfirmedOrder] = useState<SecureCheckoutOrderResponse | null>(null);
  const [confirmedPaidTo, setConfirmedPaidTo] = useState<'primary' | 'alternate' | undefined>(
    undefined
  );
  const [confirmedUtr, setConfirmedUtr] = useState('');
  const [upiTarget, setUpiTarget] = useState<'primary' | 'alternate'>('primary');

  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettingsRow>(
    DEFAULT_STORE_PAYMENT_SETTINGS
  );
  const [loadingPaymentSettings, setLoadingPaymentSettings] = useState(true);

  const [availableLoyaltyPoints, setAvailableLoyaltyPoints] = useState(0);
  const [loadingLoyalty, setLoadingLoyalty] = useState(false);
  const [pointsToRedeem, setPointsToRedeem] = useState(0);

  const [utrNumber, setUtrNumber] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState('');
  const [uploadingScreenshot, setUploadingScreenshot] = useState(false);

  const [form, setForm] = useState({
    fullName: user?.displayName || '',
    email: user?.email || '',
    address: '',
    city: '',
    state: '',
    zipCode: '',
    phone: '',
    orderNotes: '',
    paymentMethod: 'COD' as 'COD' | 'UPI',
  });

  useEffect(() => {
    let cancelled = false;
    setLoadingPaymentSettings(true);
    fetchStorePaymentSettings()
      .then((settings) => {
        if (!cancelled && settings) {
          setPaymentSettings(settings);
        }
      })
      .catch(() => {
        // Keep safe default (COD enabled) if payment settings fail to load transiently
      })
      .finally(() => {
        if (!cancelled) setLoadingPaymentSettings(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setAvailableLoyaltyPoints(0);
      setPointsToRedeem(0);
      return;
    }

    setForm((prev) => ({
      ...prev,
      fullName: prev.fullName || user.displayName || '',
      email: prev.email || user.email || '',
    }));

    let cancelled = false;
    setLoadingLoyalty(true);
    fetchCustomerProfile()
      .then((profile) => {
        if (cancelled) return;
        setAvailableLoyaltyPoints(Math.max(0, Math.floor(Number(profile.loyaltyPoints) || 0)));
        setForm((prev) => ({
          ...prev,
          fullName: prev.fullName || profile.fullName || user.displayName || '',
          phone: prev.phone || profile.phone || '',
          address: prev.address || profile.addressLine || '',
          city: prev.city || profile.city || '',
          state: prev.state || profile.state || '',
          zipCode: prev.zipCode || profile.pincode || '',
        }));
      })
      .catch(() => {
        if (!cancelled) setAvailableLoyaltyPoints(0);
      })
      .finally(() => {
        if (!cancelled) setLoadingLoyalty(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const primaryUpiId = (paymentSettings.primary_upi_id || '').trim();
  const secondaryUpiId = (paymentSettings.secondary_upi_id || '').trim();
  const hasValidPrimaryUpi = !validateUpiId(primaryUpiId);
  const hasValidSecondaryUpi = Boolean(secondaryUpiId && UPI_ID_REGEX.test(secondaryUpiId));
  const isUpiEnabled = Boolean(paymentSettings.enable_upi && hasValidPrimaryUpi);
  const isCodEnabled = Boolean(paymentSettings.enable_cod);

  const enabledMethods = useMemo<Array<'COD' | 'UPI'>>(() => {
    const list: Array<'COD' | 'UPI'> = [];
    if (isUpiEnabled) list.push('UPI');
    if (isCodEnabled) list.push('COD');
    return list;
  }, [isUpiEnabled, isCodEnabled]);

  useEffect(() => {
    if (enabledMethods.length > 0 && !enabledMethods.includes(form.paymentMethod)) {
      setForm((prev) => ({ ...prev, paymentMethod: enabledMethods[0] }));
      setUpiTarget('primary');
    }
  }, [enabledMethods, form.paymentMethod]);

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

  // Keep minimum ₹1.00 payable so UPI QR & order totals remain valid; server recalculates authoritatively
  const maxRedeemable =
    subtotal >= LOYALTY_CONFIG.MIN_REDEEM_POINTS + 1
      ? Math.max(0, Math.min(availableLoyaltyPoints, Math.floor(subtotal) - 1))
      : 0;

  useEffect(() => {
    setPointsToRedeem((prev) => {
      if (prev === 0) return 0;
      if (maxRedeemable < LOYALTY_CONFIG.MIN_REDEEM_POINTS) return 0;
      return Math.min(prev, maxRedeemable);
    });
  }, [maxRedeemable]);

  const estimatedDiscount = pointsToRedeem * LOYALTY_CONFIG.POINT_VALUE_INR;
  const estimatedTotal = Math.max(0, subtotal - estimatedDiscount);
  const estimatedPointsEarned = user ? Math.floor(estimatedTotal / 100) : 0;

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    if (name === 'zipCode') {
      const cleaned = cleanPincode(value);
      setForm((prev) => ({ ...prev, zipCode: cleaned }));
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
    if (form.fullName.trim().length < 2) {
      showToast('Please enter recipient full name (at least 2 characters)', 'error');
      return false;
    }
    if (!form.email.trim() || !form.email.includes('@')) {
      showToast('Please enter a valid email address', 'error');
      return false;
    }
    if (form.address.trim().length < 4) {
      showToast('Please enter street delivery address (at least 4 characters)', 'error');
      return false;
    }
    if (form.city.trim().length < 2) {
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

  if (step === 'confirmation' && confirmedOrder) {
    const isUpiVerification = confirmedOrder.paymentMethod === 'UPI';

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
                isUpiVerification
                  ? 'bg-amber-50 text-amber-600 border-amber-200'
                  : 'bg-emerald-50 text-emerald-600 border-emerald-200'
              }`}
            >
              {isUpiVerification ? (
                <Clock className="w-12 h-12" />
              ) : (
                <CheckCircle2 className="w-12 h-12" />
              )}
            </div>

            <div className="space-y-2">
              <span
                className={`inline-block px-3.5 py-1 rounded-full text-xs font-black uppercase tracking-widest ${
                  isUpiVerification
                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                    : 'bg-gold/20 text-burgundy'
                }`}
              >
                {isUpiVerification ? 'Pending verification' : 'Order Confirmed (COD)'}
              </span>
              <h1 className="text-3xl sm:text-5xl font-serif font-black text-burgundy">
                {isUpiVerification ? 'Payment Submitted!' : 'Thank You for Gifting!'}
              </h1>
              <p className="text-sm sm:text-base text-stone-600 max-w-lg mx-auto">
                {isUpiVerification ? (
                  <>
                    Your order{' '}
                    <strong className="font-mono text-burgundy">
                      #{confirmedOrder.orderNumber}
                    </strong>{' '}
                    has been saved with status <strong>Pending verification</strong>. We will verify
                    UTR <strong className="font-mono text-burgundy">{confirmedUtr}</strong> shortly.
                  </>
                ) : (
                  <>
                    Your Cash on Delivery order{' '}
                    <strong className="font-mono text-burgundy">
                      #{confirmedOrder.orderNumber}
                    </strong>{' '}
                    has been received and is being prepared at our Andheri East, Mumbai studio.
                  </>
                )}
              </p>
            </div>

            <div className="bg-cream-dark rounded-2xl p-5 sm:p-6 border border-gold-light/60 text-left space-y-4 text-xs sm:text-sm">
              {Array.isArray(confirmedOrder.items) && confirmedOrder.items.length > 0 && (
                <div className="space-y-2 pb-3 border-b border-gold-light/40">
                  <p className="text-[10px] font-black uppercase tracking-wider text-stone-500">
                    Confirmed Items
                  </p>
                  {confirmedOrder.items.map((item) => (
                    <div
                      key={item.productId}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-stone-700 font-medium truncate">
                        {item.productName} × {item.quantity}
                      </span>
                      <span className="font-sans font-bold text-burgundy tabular-nums shrink-0">
                        {formatINR(item.lineTotal)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5 pb-3 border-b border-gold-light/40">
                <div className="flex justify-between text-xs text-stone-600">
                  <span>Items Subtotal</span>
                  <span className="font-sans font-bold text-burgundy tabular-nums">
                    {formatINR(confirmedOrder.subtotalAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-stone-600">
                  <span>Delivery Charges</span>
                  <span className="font-sans font-bold text-emerald-700 tabular-nums">
                    {confirmedOrder.shippingCharge === 0
                      ? 'FREE (₹0)'
                      : formatINR(confirmedOrder.shippingCharge)}
                  </span>
                </div>
                {confirmedOrder.discountAmount > 0 && (
                  <div className="flex justify-between text-xs text-emerald-700">
                    <span>Loyalty Points Discount</span>
                    <span className="font-sans font-bold tabular-nums">
                      -{formatINR(confirmedOrder.discountAmount)}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex justify-between pb-2.5 border-b border-gold-light/40">
                <span className="font-bold uppercase tracking-wider text-stone-500">
                  {confirmedOrder.paymentMethod === 'COD' ? 'Payable on Delivery' : 'Total Paid'}
                </span>
                <span className="font-sans font-black text-xl text-burgundy tabular-nums">
                  {formatINR(confirmedOrder.totalAmount)}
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
                    {confirmedOrder.paymentMethod === 'COD'
                      ? 'Cash on Delivery (COD)'
                      : confirmedPaidTo === 'alternate'
                        ? 'UPI (Alternate UPI)'
                        : 'UPI (Primary UPI)'}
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

            {(confirmedOrder.pointsEarned > 0 || confirmedOrder.pointsRedeemed > 0) && (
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
                      {confirmedOrder.pointsEarned > 0 &&
                        `+${confirmedOrder.pointsEarned} pts queued (credited upon verification)`}
                      {confirmedOrder.pointsEarned > 0 &&
                        confirmedOrder.pointsRedeemed > 0 &&
                        ' • '}
                      {confirmedOrder.pointsRedeemed > 0 &&
                        `${confirmedOrder.pointsRedeemed} points redeemed`}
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
                  to={`/track-order?orderId=${encodeURIComponent(confirmedOrder.orderNumber)}`}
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

  const primaryPayeeName = paymentSettings.payee_name?.trim() || STORE_INFO.storeName;
  const upiDeepLink = hasValidPrimaryUpi
    ? buildUpiDeepLink({
        upiId: primaryUpiId,
        payeeName: primaryPayeeName,
        amount: estimatedTotal,
        note: 'Gift Gallery Order',
      })
    : '';

  const alternatePayeeName =
    paymentSettings.secondary_payee_name?.trim() || primaryPayeeName || STORE_INFO.storeName;
  const alternateUpiDeepLink = hasValidSecondaryUpi
    ? buildUpiDeepLink({
        upiId: secondaryUpiId,
        payeeName: alternatePayeeName,
        amount: estimatedTotal,
        note: 'Gift Gallery Order',
      })
    : '';

  const requiresUtrVerification = form.paymentMethod === 'UPI';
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

    if (pointsToRedeem > 0 && pointsToRedeem < LOYALTY_CONFIG.MIN_REDEEM_POINTS) {
      showToast(
        `Minimum ${LOYALTY_CONFIG.MIN_REDEEM_POINTS} loyalty points are required to redeem.`,
        'error'
      );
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
      // Refresh live payment settings from server before order submission
      const liveSettings = await fetchStorePaymentSettings();
      setPaymentSettings(liveSettings);

      const livePrimaryUpi = (liveSettings.primary_upi_id || '').trim();
      const liveSecondaryUpi = (liveSettings.secondary_upi_id || '').trim();

      if (form.paymentMethod === 'UPI') {
        if (!liveSettings.enable_upi) {
          throw new Error('UPI payment is currently disabled. Please select Cash on Delivery.');
        }
        if (upiTarget === 'alternate') {
          if (!liveSecondaryUpi || !UPI_ID_REGEX.test(liveSecondaryUpi)) {
            setUpiTarget('primary');
            throw new Error(
              'Alternate UPI option is no longer available. Please select Primary UPI or Cash on Delivery.'
            );
          }
        } else if (validateUpiId(livePrimaryUpi)) {
          throw new Error(
            'UPI payment configuration changed or is currently unavailable. Please review payment details.'
          );
        }
      } else if (form.paymentMethod === 'COD' && !liveSettings.enable_cod) {
        throw new Error('Cash on Delivery is currently disabled. Please choose another payment method.');
      }

      let uploadedProofUrl = '';
      if (requiresUtrVerification && screenshotFile) {
        setUploadingScreenshot(true);
        try {
          const uploaded = await uploadPaymentScreenshot(screenshotFile);
          uploadedProofUrl = uploaded.url;
        } finally {
          setUploadingScreenshot(false);
        }
      }

      // Authoritative checkout: POST /api/orders calculates unit prices, loyalty discount, stock & total on the server
      const order = await placeSecureOrder({
        customerName: form.fullName.trim(),
        customerEmail: form.email.trim(),
        customerPhone: form.phone.trim(),
        shippingAddress: form.address.trim(),
        shippingCity: form.city.trim(),
        shippingState: form.state.trim(),
        shippingPincode: form.zipCode.trim(),
        paymentMethod: form.paymentMethod,
        items: items.map((item) => ({
          productId: item.id,
          quantity: item.quantity,
          giftWrap: Boolean(item.giftWrap),
          giftMessage: item.giftMessage || '',
        })),
        pointsToRedeem,
        orderNotes: form.orderNotes.trim(),
        ...(form.paymentMethod === 'UPI'
          ? {
              upiTarget,
              utrNumber: trimmedUtr,
              ...(uploadedProofUrl ? { paymentProofUrl: uploadedProofUrl } : {}),
            }
          : {}),
      });

      setConfirmedOrder(order);
      setConfirmedPaidTo(order.paymentMethod === 'UPI' ? upiTarget : undefined);
      setConfirmedUtr(order.paymentMethod === 'UPI' ? trimmedUtr : '');
      setStep('confirmation');
      clearCart();
      showToast(
        order.paymentMethod === 'UPI'
          ? 'Order submitted for payment verification!'
          : 'Cash on Delivery order placed successfully!'
      );
    } catch (err: unknown) {
      console.error('Order error:', err);
      void refreshCart();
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

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                      City
                    </label>
                    <input
                      name="city"
                      className="input-field"
                      value={form.city}
                      onChange={handleInputChange}
                      placeholder="e.g. Mumbai"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                      State (Optional)
                    </label>
                    <input
                      name="state"
                      className="input-field"
                      value={form.state}
                      onChange={handleInputChange}
                      placeholder="e.g. Maharashtra"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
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
                      placeholder="6-digit pincode"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                      Phone Number
                    </label>
                    <input
                      name="phone"
                      maxLength={15}
                      className="input-field"
                      value={form.phone}
                      onChange={handleInputChange}
                      placeholder="10-digit mobile number"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
                    Delivery / Gift Notes (Optional)
                  </label>
                  <textarea
                    name="orderNotes"
                    rows={2}
                    maxLength={1000}
                    className="input-field min-h-[76px] py-3"
                    value={form.orderNotes}
                    onChange={handleInputChange}
                    placeholder="Gate code, preferred delivery time, or special packing instructions"
                  />
                </div>

                <div className="p-3.5 rounded-2xl bg-emerald-50/80 border border-emerald-200 flex items-center gap-3 text-xs text-emerald-900">
                  <Truck className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    <strong>Free Pan-India Shipping (₹0)</strong> on every Gift Gallery order.
                  </span>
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
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-stone-600">Shipping</span>
                    <span className="font-sans font-bold text-emerald-700">FREE (₹0)</span>
                  </div>
                  {estimatedDiscount > 0 && (
                    <div className="flex items-center justify-between text-emerald-700">
                      <span className="font-bold">Loyalty Discount</span>
                      <span className="font-sans font-bold tabular-nums">
                        -{formatINR(estimatedDiscount)}
                      </span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-gold-light flex items-center justify-between text-sm font-black text-burgundy">
                    <span>Estimated Total</span>
                    <span className="font-sans tabular-nums">{formatINR(estimatedTotal)}</span>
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
                            {loadingLoyalty ? (
                              'Checking your points balance...'
                            ) : (
                              <>
                                Available:{' '}
                                <strong className="font-mono text-burgundy">
                                  {availableLoyaltyPoints.toLocaleString('en-IN')} pts
                                </strong>{' '}
                                (Worth{' '}
                                {formatINR(
                                  availableLoyaltyPoints * LOYALTY_CONFIG.POINT_VALUE_INR
                                )}
                                )
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      {availableLoyaltyPoints >= LOYALTY_CONFIG.MIN_REDEEM_POINTS &&
                      maxRedeemable >= LOYALTY_CONFIG.MIN_REDEEM_POINTS ? (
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

                    {availableLoyaltyPoints >= LOYALTY_CONFIG.MIN_REDEEM_POINTS &&
                      maxRedeemable >= LOYALTY_CONFIG.MIN_REDEEM_POINTS && (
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
                            {pointsToRedeem > 0 && pointsToRedeem < LOYALTY_CONFIG.MIN_REDEEM_POINTS
                              ? `Enter at least ${LOYALTY_CONFIG.MIN_REDEEM_POINTS} pts or 0`
                              : pointsToRedeem > 0
                                ? `Estimated Savings: -${formatINR(estimatedDiscount)}`
                                : `Up to ${formatINR(maxRedeemable)} off available`}
                          </span>
                        </div>
                      )}
                  </div>
                )}

                <div className="space-y-4">
                  <div className="space-y-1">
                    <h3 className="text-lg sm:text-xl font-serif font-bold text-burgundy">
                      Select Payment Method
                    </h3>
                    <p className="text-xs text-stone-600 leading-relaxed">
                      Pay by Cash on Delivery or UPI. Delivery is free. For UPI, pay the exact amount
                      and enter the UTR (transaction reference) number to complete your order.
                    </p>
                  </div>

                  {loadingPaymentSettings ? (
                    <div className="p-6 rounded-2xl border border-gold-light bg-cream-dark/40 flex items-center justify-center gap-2 text-xs text-stone-600">
                      <Loader2 className="w-4 h-4 animate-spin text-burgundy" />
                      Loading payment options...
                    </div>
                  ) : enabledMethods.length === 0 ? (
                    <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <p>
                        No payment methods are currently enabled by the store. Please contact support
                        to complete your order.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3.5 sm:gap-4">
                      {/* Primary UPI */}
                      {isUpiEnabled && (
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
                                  GPay, PhonePe, Paytm, BHIM • {primaryUpiId}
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
                              <div className="bg-white p-4 sm:p-6 rounded-2xl border border-gold-light/60 space-y-5 text-xs text-stone-700">
                                <div className="grid grid-cols-2 gap-3 pb-3.5 border-b border-gold-light/40 text-left">
                                  <div>
                                    <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 block">
                                      Payee Name
                                    </span>
                                    <p className="font-serif font-bold text-base text-burgundy truncate">
                                      {primaryPayeeName}
                                    </p>
                                  </div>

                                  <div className="text-right">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 block">
                                      Amount to Pay
                                    </span>
                                    <p className="font-mono font-black text-xl text-burgundy">
                                      {formatINR(estimatedTotal)}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-col gap-4">
                                  <div className="order-1 sm:order-3 flex justify-center">
                                    <a
                                      href={upiDeepLink}
                                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 bg-burgundy text-gold rounded-xl font-bold text-sm sm:text-xs hover:bg-burgundy-light shadow-md shadow-burgundy/15 transition-all"
                                    >
                                      <Smartphone className="w-4 h-4" />
                                      Pay with UPI app
                                    </a>
                                  </div>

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
                                      {formatINR(estimatedTotal)} • {primaryUpiId}
                                    </p>
                                  </div>

                                  <div className="order-3 sm:order-2 space-y-2 text-center">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                      Primary UPI ID
                                    </span>
                                    <div className="flex flex-wrap items-center justify-center gap-2">
                                      <span className="font-mono font-bold text-sm text-burgundy bg-cream-dark px-3.5 py-2 rounded-xl border border-gold-light break-all">
                                        {primaryUpiId}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => copyText(primaryUpiId, 'Primary UPI ID')}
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

                      {/* Alternate UPI */}
                      {isUpiEnabled && hasValidSecondaryUpi && (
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
                                  GPay, PhonePe, Paytm, BHIM • {secondaryUpiId}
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
                                      {formatINR(estimatedTotal)}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-col gap-4">
                                  <div className="md:hidden flex justify-center">
                                    <a
                                      href={alternateUpiDeepLink}
                                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-burgundy text-gold rounded-xl font-bold text-sm hover:bg-burgundy-light shadow-md shadow-burgundy/15 transition-all"
                                    >
                                      <Smartphone className="w-4 h-4" />
                                      Pay with alternate UPI app
                                    </a>
                                  </div>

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
                                      {formatINR(estimatedTotal)} • {secondaryUpiId}
                                    </p>
                                  </div>

                                  <div className="space-y-2 text-center">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                      Alternate UPI ID
                                    </span>
                                    <div className="flex flex-wrap items-center justify-center gap-2">
                                      <span className="font-mono font-bold text-sm text-burgundy bg-cream-dark px-3.5 py-2 rounded-xl border border-gold-light break-all">
                                        {secondaryUpiId}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          copyText(secondaryUpiId, 'Alternate UPI ID')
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

                      {/* Cash on Delivery (COD) */}
                      {isCodEnabled && (
                        <div
                          className={`p-4 sm:p-6 rounded-2xl border-2 transition-all ${
                            form.paymentMethod === 'COD'
                              ? 'border-burgundy bg-cream-dark shadow-sm ring-1 ring-burgundy/20'
                              : 'border-gold-light hover:border-gold bg-white'
                          }`}
                        >
                          <label className="flex items-center justify-between gap-3 cursor-pointer">
                            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                              <div className="w-10 h-10 sm:w-12 sm:h-12 bg-white rounded-xl flex items-center justify-center text-burgundy shadow-xs border border-gold-light/40 shrink-0">
                                <Banknote className="w-5 h-5 sm:w-6 sm:h-6 text-burgundy" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                  <p className="font-bold text-sm sm:text-base text-burgundy">
                                    Cash on Delivery (COD)
                                  </p>
                                  <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase rounded-full tracking-wider">
                                    ₹0 Delivery
                                  </span>
                                </div>
                                <p className="text-xs text-text-main/60 mt-0.5">
                                  Pay in cash or UPI upon doorstep delivery across India
                                </p>
                              </div>
                            </div>
                            <input
                              type="radio"
                              name="paymentChoice"
                              value="COD"
                              checked={form.paymentMethod === 'COD'}
                              onChange={() => {
                                setForm((prev) => ({ ...prev, paymentMethod: 'COD' }));
                                setUpiTarget('primary');
                              }}
                              className="w-5 h-5 text-burgundy shrink-0"
                            />
                          </label>

                          {form.paymentMethod === 'COD' && (
                            <div className="mt-4 pt-4 border-t border-gold-light/60 text-xs text-stone-600 space-y-2">
                              <div className="flex items-center gap-2 font-bold text-burgundy">
                                <Truck className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span>Pay {formatINR(estimatedTotal)} when your gift arrives</span>
                              </div>
                              <p className="leading-relaxed text-stone-600">
                                No extra COD surcharge and ₹0 shipping fee. Stock is reserved and
                                final pricing is verified by our server when you confirm your order.
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* UTR & Screenshot Verification Form for UPI */}
                      {requiresUtrVerification && (
                        <div className="p-4 sm:p-6 rounded-2xl bg-cream-dark/70 border-2 border-gold/60 space-y-4">
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-black uppercase tracking-wider text-burgundy">
                                Payment Verification Details
                              </p>
                              <span className="text-[11px] font-mono font-bold text-burgundy bg-white px-2.5 py-0.5 rounded-lg border border-gold-light">
                                Paid to:{' '}
                                {upiTarget === 'alternate'
                                  ? `Alternate (${secondaryUpiId})`
                                  : `Primary (${primaryUpiId})`}
                              </span>
                            </div>
                            <p className="text-[11px] text-stone-600 mt-0.5">
                              Pay the exact amount ({formatINR(estimatedTotal)}) via UPI and enter
                              your UTR (transaction reference) number below to complete your order.
                              Your order will be saved as <strong>Pending verification</strong>.
                            </p>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-xs font-bold text-burgundy block">
                              UTR / Transaction Reference ID *
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. 412389123456"
                              value={utrNumber}
                              onChange={(e) => setUtrNumber(e.target.value)}
                              className={`input-field bg-white font-mono text-sm tracking-wider ${
                                utrValidationError ? 'border-red-400' : ''
                              }`}
                              maxLength={40}
                            />
                            {utrValidationError && (
                              <p className="text-[11px] font-bold text-red-600">
                                {utrValidationError}
                              </p>
                            )}
                          </div>

                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <label className="text-xs font-bold text-burgundy">
                                Payment Screenshot (Optional)
                              </label>
                              <span className="text-[10px] text-stone-500">
                                PNG/JPG/WebP up to 5 MB
                              </span>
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
                    </div>
                  )}
                </div>

                <div className="bg-cream-dark p-4 sm:p-6 rounded-2xl flex items-start gap-3 sm:gap-4">
                  <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6 text-gold shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-xs sm:text-sm font-bold text-burgundy">
                      Server-Verified Pricing &amp; Stock
                    </p>
                    <p className="text-xs text-text-main/60 leading-relaxed">
                      Every order&apos;s item prices, loyalty discount, stock availability, and total
                      are calculated and reserved atomically on the server at checkout.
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
                        Sign in with Google or your Gift Gallery account so your order and payment
                        receipt stay securely linked to you.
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
                    disabled={submitting || loadingPaymentSettings || enabledMethods.length === 0}
                    className="btn-primary w-full h-14 sm:h-16 text-base sm:text-lg flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin" />
                        <span>
                          {uploadingScreenshot
                            ? 'Uploading Payment Screenshot...'
                            : 'Submitting Order...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span>
                          {requiresUtrVerification
                            ? `Submit ${formatINR(estimatedTotal)} Payment for Verification`
                            : `Confirm COD Order (${formatINR(estimatedTotal)})`}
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
              <div className="flex justify-between text-sm">
                <span className="font-bold text-text-main/70">Items Subtotal</span>
                <span className="font-sans font-bold text-burgundy tabular-nums">
                  {formatINR(subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="font-bold text-text-main/70">Delivery Charges</span>
                <span className="font-sans font-bold text-emerald-700 tabular-nums">
                  FREE (₹0)
                </span>
              </div>
              {estimatedDiscount > 0 && (
                <div className="flex justify-between text-sm text-emerald-700">
                  <span className="font-bold">Loyalty Points ({pointsToRedeem} pts)</span>
                  <span className="font-sans font-bold tabular-nums">
                    -{formatINR(estimatedDiscount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-lg font-serif font-black text-burgundy pt-3 border-t border-gold-light">
                <span>Estimated Total</span>
                <span className="text-xl font-sans font-black tabular-nums">
                  {formatINR(estimatedTotal)}
                </span>
              </div>

              {user && estimatedPointsEarned > 0 && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs text-emerald-800">
                  <span className="flex items-center gap-1.5 font-bold">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    Rewards on this order
                  </span>
                  <span className="font-sans font-black tabular-nums">
                    +{estimatedPointsEarned} pts
                  </span>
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
