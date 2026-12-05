import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Award,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Heart,
  Menu,
  MessageCircle,
  Phone,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { CATEGORIES, STORE_INFO } from '../data/storeConfig';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useNavigation } from '../contexts/NavigationContext';
import { useWishlist } from '../contexts/WishlistContext';
import { fetchActiveProductsFromSupabase } from '../services/productService';
import { Category, Product } from '../types/store';
import { formatINR } from '../utils/formatters';

export const Header: React.FC = () => {
  const { items, subtotal } = useCart();
  const { wishlist } = useWishlist();
  const { openSidebar, openCart } = useNavigation();
  const { user, loyaltyPoints, isAdmin } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [results, setResults] = useState<{ products: Product[]; categories: Category[] }>({
    products: [],
    categories: [],
  });
  const [announcementIdx, setAnnouncementIdx] = useState(0);

  const location = useLocation();
  const navigate = useNavigate();
  const desktopSearchRef = useRef<HTMLDivElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setAnnouncementIdx((prev) => (prev + 1) % STORE_INFO.announcements.length);
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (searchQuery.trim().length > 1) {
      const timer = setTimeout(async () => {
        try {
          const allActive = await fetchActiveProductsFromSupabase();
          const qLower = searchQuery.toLowerCase();
          const matchingProducts = allActive
            .filter((p) => {
              const matchesText =
                p.name.toLowerCase().includes(qLower) ||
                p.sku.toLowerCase().includes(qLower) ||
                p.category.toLowerCase().includes(qLower);
              const matchesCat =
                selectedCategory === 'All' || p.categorySlug === selectedCategory;
              return matchesText && matchesCat;
            })
            .slice(0, 4);
          const matchingCategories = CATEGORIES.filter((c) =>
            c.name.toLowerCase().includes(qLower)
          ).slice(0, 3);
          setResults({ products: matchingProducts, categories: matchingCategories });
          setDropdownOpen(true);
        } catch {
          const matchingCategories = CATEGORIES.filter((c) =>
            c.name.toLowerCase().includes(searchQuery.toLowerCase())
          ).slice(0, 3);
          setResults({ products: [], categories: matchingCategories });
          setDropdownOpen(true);
        }
      }, 250);
      return () => clearTimeout(timer);
    }
    setDropdownOpen(false);
    setResults({ products: [], categories: [] });
  }, [searchQuery, selectedCategory]);

  useEffect(() => {
    setMobileSearchOpen(false);
    setDropdownOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (desktopSearchRef.current && !desktopSearchRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  useEffect(() => {
    if (mobileSearchOpen && mobileInputRef.current) {
      mobileInputRef.current.focus();
    }
  }, [mobileSearchOpen]);

  const handleSearchSubmit = (e?: React.FormEvent, override?: string) => {
    e?.preventDefault();
    const q = override === undefined ? searchQuery : override;
    if (!q.trim() && selectedCategory === 'All') return;
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (selectedCategory !== 'All') params.set('category', selectedCategory);
    navigate(`/shop?${params.toString()}`);
    setMobileSearchOpen(false);
    setDropdownOpen(false);
  };

  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <>
      <div className="bg-burgundy text-white text-[11px] md:text-xs font-semibold py-2 px-3 sm:px-4 relative z-50 overflow-hidden border-b border-burgundy-light/40">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <button
            onClick={() =>
              setAnnouncementIdx(
                (prev) =>
                  (prev - 1 + STORE_INFO.announcements.length) % STORE_INFO.announcements.length
              )
            }
            className="hidden sm:inline-flex text-white/60 hover:text-white p-0.5 rounded transition-colors shrink-0"
            aria-label="Previous announcement"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <div className="flex-1 text-center h-[18px] overflow-hidden relative min-w-0">
            <AnimatePresence mode="wait">
              <motion.div
                key={announcementIdx}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.3 }}
                className="w-full flex items-center justify-center gap-2"
              >
                <span className="truncate">{STORE_INFO.announcements[announcementIdx]}</span>
              </motion.div>
            </AnimatePresence>
          </div>

          <button
            onClick={() =>
              setAnnouncementIdx((prev) => (prev + 1) % STORE_INFO.announcements.length)
            }
            className="hidden sm:inline-flex text-white/60 hover:text-white p-0.5 rounded transition-colors shrink-0"
            aria-label="Next announcement"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center shrink-0 pl-2 sm:pl-3 border-l border-white/20">
            <a
              href={STORE_INFO.phone.tel}
              className="hidden md:flex items-center gap-2 text-white hover:text-gold transition-colors text-xs"
              aria-label={`Call us at ${STORE_INFO.phone.display}`}
            >
              <Phone className="w-3.5 h-3.5 text-gold shrink-0" />
              <span className="flex items-center gap-1.5">
                <span className="text-gold-light font-semibold">Call us:</span>
                <strong className="font-sans font-extrabold text-xs lg:text-[13px] tracking-wider tabular-nums text-white bg-white/15 px-2 py-0.5 rounded border border-white/25">
                  {STORE_INFO.phone.display}
                </strong>
              </span>
            </a>
            <a
              href={STORE_INFO.socialLinks.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="md:hidden flex items-center justify-center p-0.5 text-[#25D366] hover:text-white transition-colors"
              aria-label="WhatsApp Support"
            >
              <MessageCircle className="w-4 h-4 fill-current" />
            </a>
          </div>
        </div>
      </div>

      <header className="sticky top-0 z-40 bg-white border-b border-gold-light/60 shadow-xs">
        <div className="max-w-7xl mx-auto px-2.5 sm:px-5 lg:px-8">
          <div className="flex items-center justify-between gap-2 sm:gap-3 lg:gap-4 xl:gap-6 h-[52px] sm:h-16 md:h-20 relative">
            <div className="flex items-center gap-1 sm:gap-2.5 shrink-0 min-w-0">
              <button
                onClick={openSidebar}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-cream-dark rounded-xl transition-colors text-burgundy"
                aria-label="Open navigation menu"
              >
                <Menu className="w-5 h-5 sm:w-6 sm:h-6" />
              </button>
              <Link
                to="/"
                className="text-base sm:text-xl md:text-[22px] font-serif font-black text-burgundy tracking-tight whitespace-nowrap uppercase hover:text-burgundy-light transition-colors truncate"
              >
                Gift Gallery
              </Link>
            </div>

            <div
              ref={desktopSearchRef}
              className="hidden md:flex flex-1 min-w-[180px] max-w-md xl:max-w-xl mx-1 lg:mx-2 relative z-30"
            >
              <form
                onSubmit={handleSearchSubmit}
                className="w-full flex items-center bg-cream-dark border-2 border-gold-light/80 rounded-2xl overflow-hidden focus-within:border-burgundy focus-within:ring-2 focus-within:ring-burgundy/20 transition-all shadow-xs"
              >
                <div className="relative w-[82px] shrink-0 border-r border-gold-light/60">
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full h-11 pl-2.5 pr-4 bg-transparent text-xs font-bold text-stone-800 outline-none cursor-pointer appearance-none truncate hover:text-burgundy"
                    aria-label="Select search category"
                  >
                    <option value="All">All</option>
                    {CATEGORIES.map((cat) => (
                      <option key={cat.slug} value={cat.slug}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3 h-3 text-stone-500 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <div className="flex-1 relative flex items-center min-w-0">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onFocus={() => {
                      if (searchQuery.length > 1) setDropdownOpen(true);
                    }}
                    placeholder="Search gifts, mugs, hampers..."
                    className="w-full flex-1 h-11 px-3.5 text-xs md:text-sm font-medium text-stone-900 bg-transparent outline-none placeholder:text-stone-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="p-1 mr-1 text-stone-400 hover:text-stone-600 rounded-full shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  className="h-11 px-3.5 xl:px-5 bg-burgundy hover:bg-burgundy-light text-white font-bold flex items-center justify-center gap-1.5 transition-colors shrink-0"
                  aria-label="Submit search"
                >
                  <Search className="w-4 h-4 text-gold shrink-0" />
                  <span className="text-xs font-bold uppercase tracking-wider hidden xl:inline">
                    Search
                  </span>
                </button>
              </form>

              <AnimatePresence>
                {dropdownOpen && (results.products.length > 0 || results.categories.length > 0) && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className="absolute top-full left-0 right-0 mt-2 bg-white rounded-2xl border border-gold-light shadow-2xl overflow-hidden z-50 p-4 space-y-4"
                  >
                    {results.categories.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-burgundy">
                          Categories
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {results.categories.map((c) => (
                            <button
                              key={c.slug}
                              type="button"
                              onClick={() => {
                                navigate(`/category/${c.slug}`);
                                setDropdownOpen(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-cream-dark hover:bg-gold/20 text-xs font-bold text-burgundy border border-gold-light/40 transition-colors"
                            >
                              {c.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {results.products.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-gold-light/30">
                        <span className="text-[10px] font-black uppercase tracking-wider text-burgundy">
                          Matching Gifts
                        </span>
                        <div className="space-y-1.5">
                          {results.products.map((p) => (
                            <Link
                              key={p.id}
                              to={`/product/${p.id}`}
                              onClick={() => setDropdownOpen(false)}
                              className="flex items-center gap-3 p-2 rounded-xl hover:bg-cream-dark transition-colors group"
                            >
                              <img
                                src={p.image}
                                alt={p.name}
                                className="w-10 h-10 object-cover rounded-lg border border-gold-light/50"
                              />
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-bold text-stone-900 group-hover:text-burgundy truncate">
                                  {p.name}
                                </p>
                                <p className="text-[11px] font-mono font-bold text-gold">
                                  {formatINR(p.price)}
                                </p>
                              </div>
                              <ChevronRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-burgundy group-hover:translate-x-1 transition-all" />
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleSearchSubmit()}
                      className="w-full py-2 bg-cream-dark hover:bg-gold/15 text-xs font-bold text-burgundy rounded-xl border border-gold-light/40 transition-colors text-center"
                    >
                      View all results for &quot;{searchQuery}&quot; →
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="flex items-center gap-0.5 sm:gap-2 lg:gap-3 shrink-0">
              <nav className="hidden lg:flex items-center gap-3.5 xl:gap-5 mr-1">
                <Link
                  to="/shop"
                  className="text-xs font-bold uppercase tracking-wider text-stone-700 hover:text-burgundy transition-colors whitespace-nowrap shrink-0"
                >
                  All Gifts
                </Link>
                <Link
                  to="/category/personalized"
                  className="text-xs font-bold uppercase tracking-wider text-stone-700 hover:text-burgundy transition-colors whitespace-nowrap shrink-0"
                >
                  Personalized
                </Link>
                <Link
                  to="/category/hampers"
                  className="text-xs font-bold uppercase tracking-wider text-stone-700 hover:text-burgundy transition-colors whitespace-nowrap shrink-0"
                >
                  Hampers
                </Link>
                <Link
                  to="/book-appointment"
                  className={`text-xs font-bold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                    location.pathname === '/book-appointment'
                      ? 'text-burgundy underline underline-offset-4'
                      : 'text-stone-700 hover:text-burgundy'
                  }`}
                >
                  Appointments
                </Link>
                <Link
                  to="/gift-studio"
                  className={`inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider px-2.5 py-1.5 rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                    location.pathname === '/gift-studio'
                      ? 'bg-burgundy text-white border-burgundy'
                      : 'bg-cream-dark text-burgundy border-gold-light hover:bg-gold/20'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-gold shrink-0" />
                  Concierge
                </Link>
                {isAdmin && (
                  <Link
                    to="/admin"
                    className={`inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider px-2.5 py-1.5 rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                      location.pathname === '/admin'
                        ? 'bg-burgundy text-white border-burgundy'
                        : 'bg-gold/20 text-burgundy border-gold-light hover:bg-gold/35'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    Admin
                  </Link>
                )}
              </nav>

              {isAdmin && (
                <Link
                  to="/admin"
                  className={`lg:hidden inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 min-h-[36px] rounded-xl border text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    location.pathname === '/admin'
                      ? 'bg-burgundy text-white border-burgundy'
                      : 'bg-gold/20 text-burgundy border-gold-light hover:bg-gold/35'
                  }`}
                  aria-label="Admin Dashboard"
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Admin</span>
                </Link>
              )}

              {user ? (
                <Link
                  to="/profile"
                  className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-cream-dark hover:bg-gold/20 border border-gold-light/80 rounded-xl text-burgundy transition-colors text-xs font-bold"
                  aria-label="My Profile and Loyalty Points"
                >
                  <User className="w-4 h-4 text-burgundy shrink-0" />
                  <span className="hidden xl:inline max-w-[90px] truncate">
                    {user.displayName?.split(' ')[0] || 'Profile'}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gold/30 text-burgundy font-mono font-black text-[11px]">
                    <Award className="w-3 h-3 text-burgundy" />
                    {loyaltyPoints}
                  </span>
                </Link>
              ) : (
                <Link
                  to="/login"
                  className="hidden md:flex items-center gap-1.5 p-2 hover:bg-cream-dark rounded-xl text-stone-700 hover:text-burgundy transition-colors text-xs font-bold"
                  aria-label="Account"
                >
                  <User className="w-4 h-4 text-burgundy" />
                  <span className="hidden xl:inline">Account</span>
                </Link>
              )}

              <button
                onClick={() => setMobileSearchOpen(true)}
                className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-cream-dark rounded-xl transition-colors text-burgundy"
                aria-label="Open search bar"
              >
                <Search className="w-5 h-5" />
              </button>

              <Link
                to="/wishlist"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-cream-dark rounded-xl transition-colors text-burgundy relative group"
                aria-label="Wishlist"
              >
                <Heart className="w-5 h-5 group-hover:fill-current" />
                {wishlist.length > 0 && (
                  <span className="absolute top-2 right-2 w-2 h-2 bg-gold rounded-full border border-white" />
                )}
              </Link>

              <button
                onClick={openCart}
                className="min-w-[44px] min-h-[44px] sm:px-2.5 hover:bg-cream-dark rounded-xl transition-colors relative flex items-center justify-center gap-2.5 text-burgundy group"
                aria-label={`View Cart with ${totalItems} items`}
              >
                <div className="relative">
                  <ShoppingBag className="w-5 h-5 text-burgundy" />
                  {totalItems > 0 && (
                    <span className="absolute -top-2 -right-2.5 min-w-[18px] h-[18px] px-1 bg-gold text-burgundy font-black text-[10px] rounded-full flex items-center justify-center border-2 border-white shadow-xs">
                      {totalItems}
                    </span>
                  )}
                </div>
                <div className="hidden sm:flex flex-col items-start leading-none">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                    Cart
                  </span>
                  <span className="text-xs font-mono font-bold text-burgundy">
                    {formatINR(subtotal)}
                  </span>
                </div>
              </button>
            </div>

            <AnimatePresence>
              {mobileSearchOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.2 }}
                  className="absolute inset-0 bg-white z-50 flex items-center px-2.5 gap-1.5 shadow-md md:hidden"
                >
                  <form
                    onSubmit={handleSearchSubmit}
                    className="flex-1 flex items-center bg-cream-dark border border-gold-light rounded-xl overflow-hidden px-3 h-11 min-w-0"
                  >
                    <Search className="w-4 h-4 text-burgundy shrink-0 mr-2" />
                    <input
                      ref={mobileInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search gifts..."
                      className="w-full h-full bg-transparent text-base font-medium text-stone-900 outline-none placeholder:text-stone-400 min-w-0"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="p-1.5 text-stone-400 shrink-0"
                        aria-label="Clear search"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </form>
                  <button
                    type="button"
                    onClick={() => handleSearchSubmit()}
                    className="h-11 px-3.5 bg-burgundy text-white font-bold text-xs rounded-xl flex items-center justify-center shrink-0"
                  >
                    Go
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSearchOpen(false)}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center text-stone-500 hover:text-burgundy rounded-xl shrink-0"
                    aria-label="Close search bar"
                  >
                    <X className="w-5 h-5" />
                  </button>

                  {dropdownOpen && (results.products.length > 0 || results.categories.length > 0) && (
                    <div className="absolute top-full left-0 right-0 bg-white border-b border-gold-light shadow-2xl p-3 space-y-3 max-h-[70vh] overflow-y-auto">
                      {results.categories.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {results.categories.map((c) => (
                            <button
                              key={c.slug}
                              type="button"
                              onClick={() => {
                                navigate(`/category/${c.slug}`);
                                setMobileSearchOpen(false);
                                setDropdownOpen(false);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-cream-dark text-xs font-bold text-burgundy border border-gold-light/50"
                            >
                              {c.name}
                            </button>
                          ))}
                        </div>
                      )}
                      {results.products.length > 0 && (
                        <div className="space-y-1.5">
                          {results.products.map((p) => (
                            <Link
                              key={p.id}
                              to={`/product/${p.id}`}
                              onClick={() => {
                                setMobileSearchOpen(false);
                                setDropdownOpen(false);
                              }}
                              className="flex items-center gap-3 p-2 rounded-xl hover:bg-cream-dark"
                            >
                              <img
                                src={p.image}
                                alt={p.name}
                                className="w-10 h-10 object-cover rounded-lg border border-gold-light/50"
                              />
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-bold text-stone-900 truncate">
                                  {p.name}
                                </p>
                                <p className="text-[11px] font-mono font-bold text-gold">
                                  {formatINR(p.price)}
                                </p>
                              </div>
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>
    </>
  );
};
