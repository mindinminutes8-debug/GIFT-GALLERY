import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Heart,
  Loader2,
  LogOut,
  Package,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useNavigation } from '../contexts/NavigationContext';
import { useToast } from '../contexts/ToastContext';
import { useWishlist } from '../contexts/WishlistContext';
import { fetchProductByIdFromSupabase } from '../services/productService';
import {
  CustomerProfileSummary,
  fetchCustomerProfile,
  fetchMyOrders,
} from '../services/supabaseApiService';
import { LoyaltyTransaction, Order, OrderStatus } from '../types/store';
import { extractErrorMessage, formatINR } from '../utils/formatters';
import { getLoyaltyTier, LOYALTY_CONFIG } from '../utils/loyalty';

function getOrderStatusMeta(status: OrderStatus) {
  switch (status) {
    case 'confirmed':
      return {
        label: 'Confirmed',
        icon: CheckCircle2,
        badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
      };
    case 'packed':
      return {
        label: 'Packed',
        icon: Package,
        badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
      };
    case 'shipped':
      return {
        label: 'Shipped',
        icon: Truck,
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      };
    case 'out_for_delivery':
      return {
        label: 'Out for Delivery',
        icon: Truck,
        badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
      };
    case 'delivered':
      return {
        label: 'Delivered',
        icon: CheckCircle2,
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        icon: AlertCircle,
        badgeClass: 'bg-red-50 text-red-700 border-red-200',
      };
    default:
      return {
        label: 'Pending',
        icon: Clock,
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      };
  }
}

export const ProfilePage: React.FC = () => {
  const { user, userProfile, logout, isAdmin } = useAuth();
  const { addToCart } = useCart();
  const { openCart } = useNavigation();
  const { showToast } = useToast();
  const { wishlist } = useWishlist();
  const navigate = useNavigate();

  const [orders, setOrders] = useState<Order[]>([]);
  const [customerProfile, setCustomerProfile] = useState<CustomerProfileSummary | null>(null);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [reorderedId, setReorderedId] = useState<string | null>(null);

  const loadProfileData = useCallback(async () => {
    if (!user?.uid) {
      setOrders([]);
      setCustomerProfile(null);
      setLoadingOrders(false);
      return;
    }

    setLoadingOrders(true);
    setLoadError(null);
    try {
      const [supaOrders, supaCustomer] = await Promise.all([
        fetchMyOrders(),
        fetchCustomerProfile(),
      ]);
      setOrders(supaOrders);
      setCustomerProfile(supaCustomer);
    } catch (err) {
      console.error('Error loading Supabase profile activity:', err);
      setLoadError(extractErrorMessage(err) || 'Could not load your orders and loyalty balance.');
    } finally {
      setLoadingOrders(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    void loadProfileData();
  }, [loadProfileData]);

  const loyaltyPoints = customerProfile?.loyaltyPoints ?? 0;
  const lifetimePointsEarned = customerProfile?.lifetimePointsEarned ?? 0;

  const loyaltyHistory = useMemo<LoyaltyTransaction[]>(() => {
    const entries: LoyaltyTransaction[] = [];
    for (const order of orders) {
      const refLabel = order.orderNumber || `#${order.id.slice(0, 8)}`;
      if (order.pointsRedeemed && order.pointsRedeemed > 0) {
        entries.push({
          id: `${order.id}-redeemed`,
          userId: order.userId,
          type: 'redeemed',
          points: order.pointsRedeemed,
          description: `Redeemed ₹${order.pointsRedeemed} on ${refLabel}`,
          orderId: refLabel,
          createdAt: order.createdAt,
        });
      }
      if (order.loyaltyProcessed && order.pointsEarned && order.pointsEarned > 0) {
        entries.push({
          id: `${order.id}-earned`,
          userId: order.userId,
          type: 'earned',
          points: order.pointsEarned,
          description: `Earned from verified order ${refLabel}`,
          orderId: refLabel,
          createdAt: order.updatedAt || order.createdAt,
        });
      }
    }
    entries.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return entries.slice(0, 25);
  }, [orders]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-24 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-cream-dark border border-gold-light flex items-center justify-center mx-auto">
          <User className="w-8 h-8 text-burgundy" />
        </div>
        <h1 className="text-3xl font-serif font-black text-burgundy">Sign In to Your Account</h1>
        <p className="text-sm text-stone-600 max-w-md mx-auto">
          Access your loyalty points, past orders, saved gifts, and faster checkout.
        </p>
        <Link to="/login" className="btn-primary inline-flex px-8 py-3 text-sm">
          Sign In / Create Account
        </Link>
      </div>
    );
  }

  const tier = getLoyaltyTier(lifetimePointsEarned);
  const progressPct = tier.nextTierThreshold
    ? Math.min(100, Math.round((lifetimePointsEarned / tier.nextTierThreshold) * 100))
    : 100;

  const handleReorder = async (order: Order) => {
    setReorderingId(order.id);
    try {
      let addedCount = 0;
      let skippedCount = 0;

      for (const item of order.items) {
        if (!item.id) {
          skippedCount += 1;
          continue;
        }
        try {
          const liveProduct = await fetchProductByIdFromSupabase(item.id);
          if (liveProduct && liveProduct.status === 'active' && liveProduct.stock > 0) {
            addToCart(liveProduct, item.quantity || 1, item.giftMessage, item.giftWrap);
            addedCount += 1;
          } else {
            skippedCount += 1;
          }
        } catch {
          skippedCount += 1;
        }
      }

      if (addedCount > 0) {
        setReorderedId(order.id);
        showToast(
          skippedCount > 0
            ? `Added ${addedCount} available item(s) to bag (${skippedCount} unavailable)`
            : `Added ${addedCount} item(s) to bag`
        );
        openCart();
        setTimeout(() => setReorderedId(null), 2000);
      } else {
        showToast('These items are currently unavailable or out of stock.', 'error');
      }
    } finally {
      setReorderingId(null);
    }
  };

  const displayName =
    customerProfile?.fullName || userProfile?.name || user.displayName || 'Valued Patron';

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-8 sm:py-12 md:py-16 space-y-8 sm:space-y-12">
      {/* Header Banner */}
      <div className="bg-burgundy text-white rounded-3xl p-6 sm:p-10 shadow-xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
          <div className="flex items-center gap-4 sm:gap-5">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-2xl sm:text-3xl font-serif font-black text-gold shrink-0">
              {(displayName || user.email || 'G')[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${tier.badgeClass}`}
                >
                  {tier.name}
                </span>
                {isAdmin && (
                  <Link
                    to="/admin"
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gold text-burgundy text-[10px] font-black uppercase tracking-wider"
                  >
                    <ShieldCheck className="w-3 h-3" /> Admin Panel
                  </Link>
                )}
              </div>
              <h1 className="text-2xl sm:text-3xl font-serif font-black truncate">
                {displayName}
              </h1>
              <p className="text-xs sm:text-sm text-white/70 truncate">{user.email}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/wishlist"
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold flex items-center gap-2 transition-colors"
            >
              <Heart className="w-4 h-4 text-gold" />
              Wishlist ({wishlist.length})
            </Link>
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/');
              }}
              className="px-4 py-2.5 rounded-xl bg-white text-burgundy hover:bg-gold text-xs font-bold flex items-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-red-800 text-xs sm:text-sm">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadProfileData()}
            className="px-4 py-2 rounded-xl bg-white border border-red-200 text-red-700 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-red-100 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Loyalty Rewards & History Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-3xl border border-gold-light p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-gold">
                  Gift Gallery Rewards
                </span>
                <h2 className="text-xl sm:text-2xl font-serif font-black text-burgundy mt-0.5">
                  Loyalty Balance
                </h2>
              </div>
              <div className="w-11 h-11 rounded-xl bg-cream-dark border border-gold-light flex items-center justify-center text-burgundy">
                <Award className="w-5 h-5 text-gold" />
              </div>
            </div>

            <div className="bg-cream-dark rounded-2xl p-5 border border-gold-light/60 flex items-baseline justify-between">
              <div>
                <p className="text-3xl sm:text-4xl font-mono font-black text-burgundy">
                  {loyaltyPoints.toLocaleString('en-IN')}
                </p>
                <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500 mt-0.5">
                  Available Points
                </p>
              </div>
              <div className="text-right">
                <p className="font-mono font-bold text-lg text-emerald-700">
                  {formatINR(loyaltyPoints * LOYALTY_CONFIG.POINT_VALUE_INR)}
                </p>
                <p className="text-[11px] text-stone-500">Redemption value</p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs font-bold">
                <span className="text-burgundy">{tier.name}</span>
                <span className="text-stone-500">
                  {tier.nextTierName && tier.nextTierThreshold
                    ? `${Math.max(0, tier.nextTierThreshold - lifetimePointsEarned)} pts to ${tier.nextTierName}`
                    : 'Highest Tier Unlocked'}
                </span>
              </div>
              <div className="w-full h-2.5 bg-cream-dark rounded-full overflow-hidden border border-gold-light/50">
                <div
                  className="h-full bg-gold rounded-full transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[11px] text-stone-600">
                Earn 1 point per ₹100 spent on paid orders (1 pt = ₹1 redemption value).
              </p>
            </div>

            {loyaltyHistory.length > 0 && (
              <div className="space-y-3 pt-4 border-t border-gold-light/40">
                <h3 className="text-xs font-black uppercase tracking-widest text-burgundy">
                  Recent Points Activity
                </h3>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {loyaltyHistory.map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-cream-dark/60 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-burgundy truncate">{tx.description}</p>
                        <p className="text-[10px] text-stone-500">
                          {new Date(tx.createdAt).toLocaleDateString('en-IN')}
                        </p>
                      </div>
                      <span
                        className={`font-mono font-black shrink-0 ${
                          tx.type === 'redeemed' ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {tx.type === 'redeemed' ? `-${tx.points}` : `+${tx.points}`} pts
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Order History */}
        <div className="lg:col-span-7 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-gold">
                Purchase History
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-black text-burgundy">
                Your Orders ({orders.length})
              </h2>
            </div>
            <Link
              to="/track-order"
              className="text-xs font-bold text-burgundy hover:text-gold flex items-center gap-1"
            >
              Track by Order No. <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {loadingOrders ? (
            <div className="bg-white rounded-3xl border border-gold-light p-8 text-center text-xs font-bold text-stone-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-burgundy" />
              Loading your gifting history...
            </div>
          ) : orders.length > 0 ? (
            <div className="space-y-4">
              {orders.map((order) => {
                const statusMeta = getOrderStatusMeta(order.status);
                const StatusIcon = statusMeta.icon;
                const totalItems = order.items.reduce((s, it) => s + (it.quantity || 1), 0);
                const isAdded = reorderedId === order.id;
                const isReordering = reorderingId === order.id;
                const trackIdentifier = order.orderNumber || order.id;

                return (
                  <div
                    key={order.id}
                    className="bg-white rounded-3xl border border-gold-light p-5 sm:p-6 shadow-xs space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gold-light/40">
                      <div>
                        <span className="font-mono text-xs font-black text-burgundy">
                          {order.orderNumber || `Order #${order.id.slice(0, 8)}`}
                        </span>
                        <p className="text-[11px] text-stone-500">
                          Placed on{' '}
                          {new Date(order.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}{' '}
                          • {order.paymentMethod === 'UPI' ? 'UPI Payment' : 'Cash on Delivery (COD)'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {order.paymentStatus === 'pending_verification' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-amber-50 text-amber-800 border-amber-200">
                            <Clock className="w-3 h-3" />
                            Pending Verification
                          </span>
                        )}
                        {order.paymentStatus === 'pending' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-stone-100 text-stone-700 border-stone-200">
                            <Clock className="w-3 h-3" />
                            Payment Pending
                          </span>
                        )}
                        {order.paymentStatus === 'paid' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            Paid
                          </span>
                        )}
                        {(order.paymentStatus === 'rejected' || order.paymentStatus === 'failed') && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-red-50 text-red-700 border-red-200">
                            <AlertCircle className="w-3 h-3" />
                            {order.paymentStatus === 'failed' ? 'Payment Failed' : 'Payment Rejected'}
                          </span>
                        )}
                        {order.paymentStatus === 'refunded' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-stone-100 text-stone-700 border-stone-300">
                            Refunded
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border ${statusMeta.badgeClass}`}
                        >
                          <StatusIcon className="w-3.5 h-3.5" />
                          {statusMeta.label}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {order.items.map((item, idx) => (
                        <div
                          key={`${item.id}-${idx}`}
                          className="flex items-center justify-between gap-3 bg-cream-dark/40 p-2.5 rounded-xl border border-gold-light/40"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {item.image ? (
                              <img
                                src={item.image}
                                alt={item.name}
                                className="w-11 h-11 rounded-lg object-cover border border-gold-light/60 shrink-0 bg-cream-dark"
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-lg border border-gold-light/60 shrink-0 bg-cream-dark flex items-center justify-center text-stone-400">
                                <Package className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              {item.id ? (
                                <Link
                                  to={`/product/${item.id}`}
                                  className="text-xs font-bold text-burgundy hover:text-gold transition-colors truncate block"
                                >
                                  {item.name}
                                </Link>
                              ) : (
                                <p className="text-xs font-bold text-burgundy truncate">
                                  {item.name}
                                </p>
                              )}
                              <p className="text-[11px] text-stone-500">
                                Qty: {item.quantity || 1} × {formatINR(item.price)}
                                {item.giftWrap ? ' • Gift Wrapped' : ''}
                              </p>
                            </div>
                          </div>
                          <span className="font-mono text-xs font-bold text-burgundy shrink-0">
                            {formatINR(item.price * (item.quantity || 1))}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gold-light/40">
                      <div className="space-y-1">
                        <div className="text-xs text-stone-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>
                            {totalItems} {totalItems === 1 ? 'item' : 'items'}
                          </span>
                          <span>• Delivery: Free (₹0)</span>
                          {order.pointsDiscount && order.pointsDiscount > 0 ? (
                            <span className="text-emerald-700 font-semibold">
                              • Saved {formatINR(order.pointsDiscount)}
                            </span>
                          ) : null}
                          <span>
                            • Total{' '}
                            <strong className="font-sans text-sm font-black text-burgundy tabular-nums">
                              {formatINR(order.subtotal)}
                            </strong>
                          </span>
                        </div>
                        {(order.pointsRedeemed || order.pointsEarned) && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {order.pointsRedeemed && order.pointsRedeemed > 0 ? (
                              <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[10px]">
                                -{order.pointsRedeemed} pts used
                              </span>
                            ) : null}
                            {order.pointsEarned && order.pointsEarned > 0 ? (
                              <span
                                className={`px-2 py-0.5 rounded-lg border font-bold text-[10px] ${
                                  order.loyaltyProcessed
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-stone-50 text-stone-600 border-stone-200'
                                }`}
                              >
                                +{order.pointsEarned} pts{' '}
                                {order.loyaltyProcessed ? 'credited' : 'on payment confirmation'}
                              </span>
                            ) : null}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Link
                          to={`/track-order?orderId=${encodeURIComponent(trackIdentifier)}`}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-cream-dark text-burgundy border border-gold-light text-xs font-bold inline-flex items-center transition-colors"
                        >
                          Track
                        </Link>
                        <button
                          type="button"
                          disabled={isReordering}
                          onClick={() => void handleReorder(order)}
                          className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all shadow-xs active:scale-95 disabled:opacity-60 ${
                            isAdded
                              ? 'bg-emerald-600 text-white'
                              : 'bg-burgundy hover:bg-burgundy-light text-white'
                          }`}
                        >
                          {isReordering ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5 text-gold" />
                          )}
                          <span>
                            {isReordering
                              ? 'Checking...'
                              : isAdded
                                ? 'Added to Cart'
                                : 'Reorder'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-10 text-center space-y-3 bg-white rounded-3xl border border-gold-light p-6">
              <ShoppingBag className="w-9 h-9 text-gold-light mx-auto" />
              <p className="text-sm font-bold text-burgundy">You haven't placed an order yet</p>
              <p className="text-xs text-stone-500 max-w-xs mx-auto">
                When you purchase a gift, your orders, live status, and one-click reorder options
                will appear here.
              </p>
              <Link
                to="/shop"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-burgundy text-white rounded-xl text-xs font-bold hover:bg-burgundy-light transition-all"
              >
                Explore Gift Collection
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
