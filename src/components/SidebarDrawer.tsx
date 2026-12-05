import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Award,
  Calendar,
  ChevronDown,
  ChevronRight,
  Gift,
  LogIn,
  LogOut,
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  Truck,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { BUDGET_FILTERS, CATEGORIES } from '../data/storeConfig';
import { useAuth } from '../contexts/AuthContext';
import { useNavigation } from '../contexts/NavigationContext';

export const SidebarDrawer: React.FC = () => {
  const { isSidebarOpen, closeSidebar } = useNavigation();
  const { user, logout, isAdmin, loyaltyPoints } = useAuth();
  const [expandedCat, setExpandedCat] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    closeSidebar();
    navigate('/');
  };

  return (
    <AnimatePresence>
      {isSidebarOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-burgundy/40 backdrop-blur-sm z-[150]"
            onClick={closeSidebar}
          />
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed inset-y-0 left-0 w-[86vw] sm:w-full max-w-[360px] bg-white z-[160] shadow-2xl flex flex-col"
          >
            <div className="p-5 sm:p-6 bg-burgundy text-white relative overflow-hidden">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/15 shadow-sm shrink-0">
                    <User className="w-5 h-5 text-gold" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-serif font-bold text-white leading-tight truncate">
                      {user ? `Hello, ${user.displayName?.split(' ')[0] || 'User'}` : 'Hello, Guest'}
                    </h3>
                    <p className="text-xs text-stone-200 mt-0.5 truncate">
                      {user ? user.email : 'Welcome to Gift Gallery'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={closeSidebar}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-white/10 rounded-xl transition-colors text-white shrink-0"
                  aria-label="Close menu"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              {user ? (
                <div className="mt-3 pt-3 border-t border-white/15 space-y-2.5">
                  <Link
                    to="/profile"
                    onClick={closeSidebar}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors"
                  >
                    <span className="flex items-center gap-2 text-xs font-bold text-white">
                      <Award className="w-4 h-4 text-gold" />
                      Loyalty Balance
                    </span>
                    <span className="font-mono font-black text-xs text-gold">
                      {loyaltyPoints.toLocaleString('en-IN')} pts →
                    </span>
                  </Link>
                  <div className="flex items-center justify-between text-xs text-gold-light">
                    <Link
                      to="/profile"
                      onClick={closeSidebar}
                      className="hover:text-white underline font-semibold transition-colors"
                    >
                      My Profile &amp; Orders
                    </Link>
                    <button
                      onClick={handleLogout}
                      className="text-stone-200 hover:text-white underline font-semibold transition-colors"
                    >
                      Log out
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-4 pt-4 border-t border-white/15 grid grid-cols-2 gap-2">
                  <Link
                    to="/login?mode=login"
                    onClick={closeSidebar}
                    className="min-h-[44px] px-3 py-2 bg-white text-burgundy font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-sm hover:bg-cream transition-colors"
                  >
                    <LogIn className="w-4 h-4 text-burgundy" />
                    Login
                  </Link>
                  <Link
                    to="/login?mode=register"
                    onClick={closeSidebar}
                    className="min-h-[44px] px-3 py-2 bg-gold text-burgundy font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-sm hover:bg-gold-light transition-colors"
                  >
                    <UserPlus className="w-4 h-4 text-burgundy" />
                    Sign up
                  </Link>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar py-6 space-y-6">
              <div className="px-6 space-y-2">
                <h4 className="text-[11px] font-black uppercase tracking-[0.25em] text-burgundy">
                  Quick Navigation
                </h4>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Link
                    to="/shop"
                    onClick={closeSidebar}
                    className="min-h-[44px] px-3 py-2 bg-cream-dark border border-gold-light/70 rounded-xl flex items-center justify-center text-xs font-bold text-burgundy hover:bg-gold/15 hover:border-gold transition-colors"
                  >
                    All Gifts
                  </Link>
                  <Link
                    to="/category/personalized"
                    onClick={closeSidebar}
                    className="min-h-[44px] px-3 py-2 bg-cream-dark border border-gold-light/70 rounded-xl flex items-center justify-center text-xs font-bold text-burgundy hover:bg-gold/15 hover:border-gold transition-colors"
                  >
                    Personalized
                  </Link>
                  <Link
                    to="/category/hampers"
                    onClick={closeSidebar}
                    className="min-h-[44px] px-3 py-2 bg-cream-dark border border-gold-light/70 rounded-xl flex items-center justify-center text-xs font-bold text-burgundy hover:bg-gold/15 hover:border-gold transition-colors"
                  >
                    Hampers
                  </Link>
                  <Link
                    to="/book-appointment"
                    onClick={closeSidebar}
                    className="min-h-[44px] px-3 py-2 bg-cream-dark border border-gold-light/70 rounded-xl flex items-center justify-center text-xs font-bold text-burgundy hover:bg-gold/15 hover:border-gold transition-colors"
                  >
                    Appointments
                  </Link>
                </div>
              </div>

              <div className="h-px bg-gold-light/30 mx-6" />

              <div className="px-6 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-[11px] font-black uppercase tracking-[0.25em] text-burgundy">
                    Shop by Category
                  </h4>
                  <span className="text-[10px] font-bold text-stone-500">
                    {CATEGORIES.length} Categories
                  </span>
                </div>
                <div className="space-y-1">
                  {CATEGORIES.map((cat) => (
                    <div key={cat.slug} className="border-b border-stone-100 last:border-none">
                      <button
                        onClick={() =>
                          setExpandedCat(expandedCat === cat.slug ? null : cat.slug)
                        }
                        className={`min-h-[48px] w-full flex items-center justify-between gap-2 py-2 text-left text-sm font-semibold transition-all ${
                          expandedCat === cat.slug
                            ? 'text-burgundy font-bold'
                            : 'text-stone-800 hover:text-burgundy'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <img
                            src={cat.image}
                            alt=""
                            className="w-8 h-8 rounded-lg object-cover border border-gold-light/60 shrink-0 bg-cream-dark"
                            loading="lazy"
                          />
                          <span className="leading-snug">{cat.name}</span>
                        </span>
                        {expandedCat === cat.slug ? (
                          <ChevronDown className="w-4 h-4 text-burgundy shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-stone-500 shrink-0" />
                        )}
                      </button>
                      <AnimatePresence>
                        {expandedCat === cat.slug && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="pl-11 pb-2 space-y-1 overflow-hidden"
                          >
                            {cat.subcategories?.map((sub) => (
                              <Link
                                key={sub.slug}
                                to={`/category/${cat.slug}/${sub.slug}`}
                                className={`min-h-[44px] flex items-center text-sm font-medium text-stone-700 hover:text-burgundy transition-colors ${
                                  sub.parentSlug ? 'pl-4 text-[13px]' : ''
                                }`}
                                onClick={closeSidebar}
                              >
                                {sub.parentSlug && (
                                  <span className="mr-1.5 text-stone-400" aria-hidden="true">
                                    &rsaquo;
                                  </span>
                                )}
                                {sub.name}
                              </Link>
                            ))}
                            <Link
                              to={`/category/${cat.slug}`}
                              className="min-h-[44px] flex items-center text-xs font-bold uppercase tracking-wider text-burgundy hover:text-gold transition-colors pt-1"
                              onClick={closeSidebar}
                            >
                              View all {cat.name} →
                            </Link>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  ))}
                </div>
              </div>

              <div className="h-px bg-gold-light/30 mx-6" />

              <div className="px-6 space-y-2">
                <h4 className="text-[11px] font-black uppercase tracking-[0.25em] text-burgundy">
                  Popular
                </h4>
                <ul className="grid grid-cols-1 gap-1">
                  <li>
                    <Link
                      to="/shop?sort=newest"
                      className="min-h-[48px] px-4 -mx-2 flex items-center justify-between text-sm font-bold text-stone-800 hover:text-burgundy hover:bg-cream-dark rounded-xl transition-all"
                      onClick={closeSidebar}
                    >
                      <span>New Arrivals</span>
                      <ChevronRight className="w-4 h-4 text-stone-500" />
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/shop?sort=popular"
                      className="min-h-[48px] px-4 -mx-2 flex items-center justify-between text-sm font-bold text-stone-800 hover:text-burgundy hover:bg-cream-dark rounded-xl transition-all"
                      onClick={closeSidebar}
                    >
                      <span>Bestsellers</span>
                      <ChevronRight className="w-4 h-4 text-stone-500" />
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/shop"
                      className="min-h-[48px] px-4 -mx-2 flex items-center justify-between text-sm font-bold text-stone-800 hover:text-burgundy hover:bg-cream-dark rounded-xl transition-all"
                      onClick={closeSidebar}
                    >
                      <span>All Gifts</span>
                      <ChevronRight className="w-4 h-4 text-stone-500" />
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/gift-studio"
                      className="min-h-[48px] px-4 -mx-2 flex items-center justify-between text-sm font-bold text-burgundy bg-cream-dark/60 hover:bg-gold/15 rounded-xl transition-all"
                      onClick={closeSidebar}
                    >
                      <span className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-gold" />
                        AI Gift Concierge
                      </span>
                      <ChevronRight className="w-4 h-4 text-burgundy" />
                    </Link>
                  </li>
                </ul>
              </div>

              <div className="px-6 space-y-2">
                <h4 className="text-[11px] font-black uppercase tracking-[0.25em] text-burgundy">
                  Budget Shortcuts
                </h4>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {BUDGET_FILTERS.map((b) => (
                    <Link
                      key={b.slug}
                      to={`/shop?maxPrice=${b.maxPrice}`}
                      onClick={closeSidebar}
                      className="min-h-[48px] px-4 py-2 bg-cream-dark border border-gold-light/60 rounded-xl flex items-center justify-center gap-1.5 text-sm font-bold text-burgundy hover:bg-gold/15 hover:border-gold transition-all"
                    >
                      <Tag className="w-3.5 h-3.5 text-gold" />
                      {b.name}
                    </Link>
                  ))}
                </div>
              </div>

              <div className="h-px bg-gold-light/30 mx-6" />

              <div className="px-6 space-y-2">
                <h4 className="text-[11px] font-black uppercase tracking-[0.25em] text-burgundy">
                  Customer Service
                </h4>
                <ul className="space-y-1">
                  {isAdmin && (
                    <li>
                      <Link
                        to="/admin"
                        className="min-h-[48px] flex items-center gap-3 text-sm font-bold text-burgundy hover:bg-cream-dark px-3 -mx-3 rounded-xl transition-all"
                        onClick={closeSidebar}
                      >
                        <ShieldCheck className="w-4 h-4 text-gold" />
                        Admin Dashboard
                      </Link>
                    </li>
                  )}
                  <li>
                    <Link
                      to="/book-appointment"
                      className="min-h-[48px] flex items-center gap-3 text-sm font-bold text-burgundy hover:bg-cream-dark px-3 -mx-3 rounded-xl transition-all"
                      onClick={closeSidebar}
                    >
                      <Calendar className="w-4 h-4 text-gold" />
                      Book an Appointment
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/track-order"
                      className="min-h-[48px] flex items-center gap-3 text-sm font-semibold text-stone-800 hover:text-burgundy hover:bg-cream-dark px-3 -mx-3 rounded-xl transition-all"
                      onClick={closeSidebar}
                    >
                      <Package className="w-4 h-4 text-stone-600" />
                      Track Order
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/shipping"
                      className="min-h-[48px] flex items-center gap-3 text-sm font-semibold text-stone-800 hover:text-burgundy hover:bg-cream-dark px-3 -mx-3 rounded-xl transition-all"
                      onClick={closeSidebar}
                    >
                      <Truck className="w-4 h-4 text-stone-600" />
                      Shipping Policy
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/contact"
                      className="min-h-[48px] flex items-center gap-3 text-sm font-semibold text-stone-800 hover:text-burgundy hover:bg-cream-dark px-3 -mx-3 rounded-xl transition-all"
                      onClick={closeSidebar}
                    >
                      <ShoppingBag className="w-4 h-4 text-stone-600" />
                      Contact Us
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/about"
                      className="min-h-[48px] flex items-center gap-3 text-sm font-semibold text-stone-800 hover:text-burgundy hover:bg-cream-dark px-3 -mx-3 rounded-xl transition-all"
                      onClick={closeSidebar}
                    >
                      <Gift className="w-4 h-4 text-stone-600" />
                      About Us
                    </Link>
                  </li>
                </ul>
              </div>
            </div>

            <div className="p-6 border-t border-gold-light/40 bg-cream-dark">
              {user ? (
                <button
                  onClick={handleLogout}
                  className="min-h-[48px] w-full flex items-center justify-center gap-2 py-3 bg-white border border-gold-light rounded-xl text-burgundy font-bold text-sm hover:bg-burgundy hover:text-white transition-all shadow-sm"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              ) : (
                <Link
                  to="/login"
                  onClick={closeSidebar}
                  className="min-h-[48px] w-full flex items-center justify-center gap-2 py-3 bg-burgundy text-white font-bold text-sm rounded-xl hover:bg-burgundy-light transition-all shadow-sm"
                >
                  Login / Sign Up
                </Link>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
