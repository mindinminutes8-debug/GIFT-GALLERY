import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Heart,
  LogOut,
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  User,
} from 'lucide-react';
import { MySpecialOccasionsSection } from '../components/MySpecialOccasionsSection';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useNavigation } from '../contexts/NavigationContext';
import { useToast } from '../contexts/ToastContext';
import { useWishlist } from '../contexts/WishlistContext';
import { LoyaltyTransaction, Order, OrderStatus } from '../types/store';
import { formatINR } from '../utils/formatters';
import {
  getLoyaltyHistory,
  getLoyaltyTier,
  getUserOrders,
  LOYALTY_CONFIG,
} from '../utils/loyalty';

function getOrderStatusMeta(status: OrderStatus) {
  switch (status) {
    case 'confirmed':
      return {
        label: 'Confirmed',
        icon: CheckCircle2,
        badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
      };
    case 'shipped':
      return {
        label: 'Shipped',
        icon: Truck,
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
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
  const { user, userProfile, loyaltyPoints, lifetimePointsEarned, logout, isAdmin } = useAuth();
  const { addToCart } = useCart();
  const { openCart } = useNavigation();
  const { showToast } = useToast();
  const { wishlist } = useWishlist();
  const navigate = useNavigate();

  const [orders, setOrders] = useState<Order[]>([]);
  const [loyaltyHistory, setLoyaltyHistory] = useState<LoyaltyTransaction[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [reorderedId, setReorderedId] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.uid) {
      setLoadingOrders(false);
      return;
    }

    let active = true;
    const load = async () => {
      setLoadingOrders(true);
      try {
        const [userOrders, history] = await Promise.all([
          getUserOrders(user.uid),
          getLoyaltyHistory(user.uid),
        ]);
        if (active) {
          setOrders(userOrders);
          setLoyaltyHistory(history);
        }
      } catch (err) {
        console.error('Error loading profile activity:', err);
      } finally {
        if (active) setLoadingOrders(false);
      }
    };
    load();

    return () => {
      active = false;
    };
  }, [user?.uid]);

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

  const handleReorder = (order: Order) => {
    order.items.forEach((item) => {
      addToCart(item, item.quantity || 1, item.giftMessage, item.giftWrap);
    });
    setReorderedId(order.id);
    showToast(`Added ${order.items.length} item(s) to bag`);
    openCart();
    setTimeout(() => setReorderedId(null), 2000);
  };

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-8 sm:py-12 md:py-16 space-y-8 sm:space-y-12">
      {/* Header Banner */}
      <div className="bg-burgundy text-white rounded-3xl p-6 sm:p-10 shadow-xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
          <div className="flex items-center gap-4 sm:gap-5">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-2xl sm:text-3xl font-serif font-black text-gold shrink-0">
              {(userProfile?.name || user.displayName || user.email || 'G')[0].toUpperCase()}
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
                {userProfile?.name || user.displayName || 'Valued Patron'}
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

      {/* My Special Occasions & Preferences */}
      <MySpecialOccasionsSection />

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
              <p className="text-[11px] text-stone-600">{tier.perks}</p>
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
              Track by ID <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {loadingOrders ? (
            <div className="bg-white rounded-3xl border border-gold-light p-8 text-center text-xs font-bold text-stone-500">
              Loading your gifting history...
            </div>
          ) : orders.length > 0 ? (
            <div className="space-y-4">
              {orders.map((order) => {
                const statusMeta = getOrderStatusMeta(order.status);
                const StatusIcon = statusMeta.icon;
                const totalItems = order.items.reduce((s, it) => s + (it.quantity || 1), 0);
                const isAdded = reorderedId === order.id;

                return (
                  <div
                    key={order.id}
                    className="bg-white rounded-3xl border border-gold-light p-5 sm:p-6 shadow-xs space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gold-light/40">
                      <div>
                        <span className="font-mono text-xs font-black text-burgundy">
                          Order #{order.id.slice(0, 8)}
                        </span>
                        <p className="text-[11px] text-stone-500">
                          Placed on{' '}
                          {new Date(order.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {order.paymentStatus === 'pending_verification' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-amber-50 text-amber-800 border-amber-200">
                            <Clock className="w-3 h-3" />
                            Pending Verification
                          </span>
                        )}
                        {order.paymentStatus === 'paid' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            Paid
                          </span>
                        )}
                        {order.paymentStatus === 'rejected' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-red-50 text-red-700 border-red-200">
                            <AlertCircle className="w-3 h-3" />
                            Payment Rejected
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
                            <img
                              src={item.image}
                              alt={item.name}
                              className="w-11 h-11 rounded-lg object-cover border border-gold-light/60 shrink-0 bg-cream-dark"
                            />
                            <div className="min-w-0">
                              <Link
                                to={`/product/${item.id}`}
                                className="text-xs font-bold text-burgundy hover:text-gold transition-colors truncate block"
                              >
                                {item.name}
                              </Link>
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
                          <span>
                            • Total Paid{' '}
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
                              <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">
                                +{order.pointsEarned} pts earned
                              </span>
                            ) : null}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Link
                          to={`/track-order?orderId=${encodeURIComponent(order.id)}`}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-cream-dark text-burgundy border border-gold-light text-xs font-bold inline-flex items-center transition-colors"
                        >
                          Track
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleReorder(order)}
                          className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all shadow-xs active:scale-95 ${
                            isAdded
                              ? 'bg-emerald-600 text-white'
                              : 'bg-burgundy hover:bg-burgundy-light text-white'
                          }`}
                        >
                          <Sparkles className="w-3.5 h-3.5 text-gold" />
                          <span>{isAdded ? 'Added to Cart' : 'Reorder'}</span>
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
