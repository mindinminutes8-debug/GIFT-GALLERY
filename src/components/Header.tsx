import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Award,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Gift,
  Heart,
  Loader2,
  Menu,
  MessageCircle,
  Phone,
  RefreshCw,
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
import { subscribeActiveProducts } from '../services/productService';
import { Category, Product } from '../types/store';
import { formatINR } from '../utils/formatters';
import { filterCategoriesForSearch, filterProductsForSearch } from '../utils/search';

interface SearchBarSlotProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  searchQuery: string;
  debouncedQuery: string;
  selectedCategory: string;
  dropdownOpen: boolean;
  isSearching: boolean;
  catalogError: string | null;
  matchedProducts: Product[];
  totalMatchedCount: number;
  matchedCategories: Category[];
  failedImages: Record<string, boolean>;
  onQueryChange: (val: string) => void;
  onCategoryChange: (val: string) => void;
  onFocusInput: () => void;
  onKeyDownInput: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onClearQuery: () => void;
  onSubmit: (e?: React.FormEvent) => void;
  onSelectCategoryLink: (slug: string) => void;
  onSelectProductLink: () => void;
  onRetryCatalog: () => void;
  onImageError: (productId: string) => void;
  isCompactMobile?: boolean;
}

const SearchBarSlot: React.FC<SearchBarSlotProps> = ({
  containerRef,
  searchQuery,
  debouncedQuery,
  selectedCategory,
  dropdownOpen,
  isSearching,
  catalogError,
  matchedProducts,
  totalMatchedCount,
  matchedCategories,
  failedImages,
  onQueryChange,
  onCategoryChange,
  onFocusInput,
  onKeyDownInput,
  onClearQuery,
  onSubmit,
  onSelectCategoryLink,
  onSelectProductLink,
  onRetryCatalog,
  onImageError,
  isCompactMobile = false,
}) => {
  const activeQuery = debouncedQuery.trim();
  const showDropdown = dropdownOpen && searchQuery.trim().length > 0;

  return (
    <div ref={containerRef} className="w-full relative z-30 min-w-0">
      <form
        onSubmit={onSubmit}
        role="search"
        className="w-full h-[46px] flex items-center bg-white border-[1.5px] border-[#C9A227] rounded-xl overflow-hidden transition-all duration-150 focus-within:border-[#9E7B12] focus-within:ring-[3px] focus-within:ring-[#C9A227]/25 focus-within:shadow-[0_0_14px_rgba(201,162,39,0.28)]"
      >
        {/* Category Dropdown */}
        <div
          className={`relative h-full shrink-0 border-r border-[#C9A227]/45 bg-[#FDFBF5] flex items-center ${
            isCompactMobile ? 'w-[72px] sm:w-[112px]' : 'w-[92px] xl:w-[98px] 2xl:w-[116px]'
          }`}
        >
          <select
            value={selectedCategory}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="w-full h-full pl-2.5 pr-6 bg-transparent text-xs sm:text-[13px] font-bold text-[#5A1010] outline-none cursor-pointer appearance-none truncate"
            aria-label="Filter search by category"
          >
            <option value="All" className="bg-white text-[#5A1010]">
              All
            </option>
            {CATEGORIES.map((cat) => (
              <option key={cat.slug} value={cat.slug} className="bg-white text-[#5A1010]">
                {cat.name}
              </option>
            ))}
          </select>
          <ChevronDown
            className="w-3.5 h-3.5 text-[#5A1010] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        </div>

        {/* Search Input with visible search icon */}
        <div className="flex-1 min-w-0 h-full flex items-center pl-2.5 pr-1 gap-2 bg-white">
          <Search
            className="w-4 h-4 text-[#5A1010]/70 shrink-0 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onQueryChange(e.target.value)}
            onFocus={onFocusInput}
            onKeyDown={onKeyDownInput}
            placeholder="Search gifts, hampers, occasions..."
            aria-label="Search gifts, hampers, occasions"
            autoComplete="off"
            className="w-full min-w-0 h-full bg-transparent text-[13px] sm:text-sm font-medium text-[#5A1010] placeholder:text-gray-500 outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={onClearQuery}
              className="p-1.5 text-[#5A1010]/55 hover:text-[#5A1010] hover:bg-cream-dark rounded-full shrink-0 transition-colors"
              aria-label="Clear search text"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Solid Maroon Search Button */}
        <button
          type="submit"
          className={`h-full bg-[#5A1010] hover:bg-[#4A0E0E] active:bg-[#3A0A0A] text-white font-bold text-xs sm:text-[13px] tracking-wide flex items-center justify-center gap-1.5 transition-colors shrink-0 cursor-pointer ${
            isCompactMobile ? 'px-3 sm:px-4' : 'px-3.5 xl:px-4'
          }`}
          aria-label="Search gifts"
        >
          <Search className="w-4 h-4 text-white shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">Search</span>
        </button>
      </form>

      {/* Live Search Suggestions Dropdown */}
      <AnimatePresence>
        {showDropdown && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.15 }}
            role="listbox"
            aria-label="Search suggestions"
            className="absolute top-full left-0 right-0 mt-1.5 bg-white rounded-xl border border-[#C9A227]/60 shadow-2xl overflow-hidden z-50 max-h-[75vh] overflow-y-auto"
          >
            {isSearching ? (
              <div className="px-4 py-5 flex items-center justify-center gap-2.5 text-sm font-medium text-[#5A1010]">
                <Loader2 className="w-4 h-4 animate-spin text-[#C9A227] shrink-0" />
                <span>Searching...</span>
              </div>
            ) : catalogError ? (
              <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-red-50/70 text-[#5A1010]">
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <p className="text-xs sm:text-sm font-medium text-red-800 leading-snug">
                    Unable to load gift catalog right now. Please try again.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRetryCatalog}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#5A1010] hover:bg-[#4A0E0E] text-white text-xs font-bold shrink-0 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              </div>
            ) : (
              <div className="p-3 sm:p-3.5 space-y-3">
                {matchedCategories.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#5A1010]/70 block px-1">
                      Categories
                    </span>
                    <div className="flex flex-wrap gap-1.5 px-1">
                      {matchedCategories.map((c) => (
                        <button
                          key={c.slug}
                          type="button"
                          onClick={() => onSelectCategoryLink(c.slug)}
                          className="px-2.5 py-1 rounded-lg bg-cream-dark hover:bg-[#C9A227]/20 text-xs font-bold text-[#5A1010] border border-[#C9A227]/40 transition-colors cursor-pointer"
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {matchedProducts.length > 0 ? (
                  <>
                    <div
                      className={`space-y-1 ${
                        matchedCategories.length > 0 ? 'pt-2.5 border-t border-gold-light/40' : ''
                      }`}
                    >
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#5A1010]/70 block px-1 pb-0.5">
                        Matching Gifts
                      </span>
                      {matchedProducts.map((p) => (
                        <Link
                          key={p.id}
                          to={`/product/${p.id}`}
                          onClick={onSelectProductLink}
                          className="flex items-center gap-3 p-2 rounded-lg hover:bg-cream-dark transition-colors group"
                        >
                          {p.image && !failedImages[p.id] ? (
                            <img
                              src={p.image}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              onError={() => onImageError(p.id)}
                              className="w-11 h-11 object-cover rounded-lg border border-gold-light/60 shrink-0 bg-cream-dark"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-lg border border-gold-light/60 bg-cream-dark flex items-center justify-center text-[#5A1010]/60 shrink-0">
                              <Gift className="w-5 h-5" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-[#5A1010] group-hover:text-burgundy-light truncate">
                              {p.name}
                            </p>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-xs font-mono font-bold text-[#9E7B12] tabular-nums">
                                {formatINR(p.price)}
                              </span>
                              {p.category && (
                                <span className="text-[11px] text-stone-500 truncate">
                                  · {p.category}
                                </span>
                              )}
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-stone-400 group-hover:text-[#5A1010] shrink-0 transition-transform group-hover:translate-x-0.5" />
                        </Link>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => onSubmit()}
                      className="w-full py-2.5 px-3 bg-cream-dark hover:bg-[#C9A227]/20 text-xs sm:text-sm font-bold text-[#5A1010] rounded-lg border border-[#C9A227]/40 transition-colors text-center cursor-pointer"
                    >
                      View all {totalMatchedCount} result{totalMatchedCount === 1 ? '' : 's'} for
                      &nbsp;&apos;{activeQuery}&apos; →
                    </button>
                  </>
                ) : (
                  <div
                    className={`py-4 px-2 text-center space-y-2 ${
                      matchedCategories.length > 0 ? 'pt-3 border-t border-gold-light/40' : ''
                    }`}
                  >
                    <p className="text-xs sm:text-sm font-semibold text-[#5A1010]">
                      No gifts found for &apos;{activeQuery || searchQuery.trim()}&apos;. Try
                      another word.
                    </p>
                    {selectedCategory !== 'All' && (
                      <button
                        type="button"
                        onClick={() => onCategoryChange('All')}
                        className="text-xs font-bold text-[#9E7B12] hover:text-[#5A1010] underline cursor-pointer"
                      >
                        Search across all categories
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const Header: React.FC = () => {
  const { items, subtotal } = useCart();
  const { wishlist } = useWishlist();
  const { openSidebar, openCart } = useNavigation();
  const { user, loyaltyPoints, isAdmin } = useAuth();

  const location = useLocation();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [isDebouncing, setIsDebouncing] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [announcementIdx, setAnnouncementIdx] = useState(0);

  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogReloadKey, setCatalogReloadKey] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const desktopSearchRef = useRef<HTMLDivElement>(null);
  const mobileSearchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setAnnouncementIdx((prev) => (prev + 1) % STORE_INFO.announcements.length);
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setCatalogLoading(true);
    setCatalogError(null);
    const unsubscribe = subscribeActiveProducts(
      (products) => {
        setCatalogProducts(products);
        setCatalogError(null);
        setCatalogLoading(false);
      },
      (err) => {
        setCatalogProducts([]);
        setCatalogError(err?.message || 'Unable to load gift catalog right now.');
        setCatalogLoading(false);
      }
    );
    return () => unsubscribe();
  }, [catalogReloadKey]);

  useEffect(() => {
    if (location.pathname === '/shop') {
      const params = new URLSearchParams(location.search);
      const q = params.get('q') || '';
      const cat = params.get('category') || 'All';
      setSearchQuery(q);
      setDebouncedQuery(q);
      setIsDebouncing(false);
      setSelectedCategory(cat);
    }
    setDropdownOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      setIsDebouncing(false);
      setDropdownOpen(false);
      return;
    }

    setIsDebouncing(true);
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
      setIsDebouncing(false);
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = desktopSearchRef.current?.contains(target) ?? false;
      const inMobile = mobileSearchRef.current?.contains(target) ?? false;
      if (!inDesktop && !inMobile) {
        setDropdownOpen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const allMatchedProducts = useMemo(() => {
    if (!debouncedQuery.trim()) return [];
    return filterProductsForSearch(catalogProducts, debouncedQuery, selectedCategory);
  }, [catalogProducts, debouncedQuery, selectedCategory]);

  const suggestedProducts = useMemo(() => allMatchedProducts.slice(0, 6), [allMatchedProducts]);

  const suggestedCategories = useMemo(() => {
    if (!debouncedQuery.trim()) return [];
    return filterCategoriesForSearch(debouncedQuery, selectedCategory).slice(0, 3);
  }, [debouncedQuery, selectedCategory]);

  const handleQueryChange = useCallback((val: string) => {
    setSearchQuery(val);
    if (val.trim().length > 0) {
      setDropdownOpen(true);
    } else {
      setDropdownOpen(false);
    }
  }, []);

  const handleCategoryChange = useCallback(
    (val: string) => {
      setSelectedCategory(val);
      if (searchQuery.trim().length > 0) {
        setDropdownOpen(true);
      }
    },
    [searchQuery]
  );

  const handleFocusInput = useCallback(() => {
    if (searchQuery.trim().length > 0) {
      setDropdownOpen(true);
    }
  }, [searchQuery]);

  const handleKeyDownInput = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setDropdownOpen(false);
      e.currentTarget.blur();
    }
  }, []);

  const handleClearQuery = useCallback(() => {
    setSearchQuery('');
    setDebouncedQuery('');
    setIsDebouncing(false);
    setDropdownOpen(false);
  }, []);

  const handleSearchSubmit = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      const trimmed = searchQuery.trim();
      if (!trimmed && selectedCategory === 'All') return;
      const params = new URLSearchParams();
      if (trimmed) params.set('q', trimmed);
      if (selectedCategory !== 'All') params.set('category', selectedCategory);
      navigate(`/shop?${params.toString()}`);
      setDropdownOpen(false);
    },
    [navigate, searchQuery, selectedCategory]
  );

  const handleSelectCategoryLink = useCallback(
    (slug: string) => {
      navigate(`/category/${slug}`);
      setDropdownOpen(false);
    },
    [navigate]
  );

  const handleSelectProductLink = useCallback(() => {
    setDropdownOpen(false);
  }, []);

  const handleRetryCatalog = useCallback(() => {
    setCatalogReloadKey((k) => k + 1);
  }, []);

  const handleImageError = useCallback((productId: string) => {
    setFailedImages((prev) => ({ ...prev, [productId]: true }));
  }, []);

  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
  const isSearching = catalogLoading || isDebouncing;

  const sharedSearchProps = {
    searchQuery,
    debouncedQuery,
    selectedCategory,
    dropdownOpen,
    isSearching,
    catalogError,
    matchedProducts: suggestedProducts,
    totalMatchedCount: allMatchedProducts.length,
    matchedCategories: suggestedCategories,
    failedImages,
    onQueryChange: handleQueryChange,
    onCategoryChange: handleCategoryChange,
    onFocusInput: handleFocusInput,
    onKeyDownInput: handleKeyDownInput,
    onClearQuery: handleClearQuery,
    onSubmit: handleSearchSubmit,
    onSelectCategoryLink: handleSelectCategoryLink,
    onSelectProductLink: handleSelectProductLink,
    onRetryCatalog: handleRetryCatalog,
    onImageError: handleImageError,
  };

  return (
    <>
      <div className="w-full max-w-full bg-burgundy text-white text-[11px] md:text-xs font-semibold py-2 px-3 sm:px-4 relative z-50 overflow-hidden border-b border-burgundy-light/40">
        <div className="w-full max-w-[1600px] mx-auto flex items-center justify-between gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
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
                className="w-full flex items-center justify-center gap-2 min-w-0"
              >
                <span className="truncate">{STORE_INFO.announcements[announcementIdx]}</span>
              </motion.div>
            </AnimatePresence>
          </div>

          <button
            type="button"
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
              className="hidden md:flex items-center gap-2 text-white hover:text-gold transition-colors text-xs whitespace-nowrap"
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

      <header className="sticky top-0 z-40 w-full max-w-full bg-white border-b border-gold-light/60 shadow-xs">
        <div className="w-full max-w-[1600px] mx-auto px-2.5 sm:px-4 lg:px-5 xl:px-5 2xl:px-6">
          <div className="flex items-center justify-between gap-1.5 sm:gap-2.5 lg:gap-3 xl:gap-3 2xl:gap-4 h-[52px] sm:h-16 lg:h-20 min-w-0 w-full">
            <div className="flex items-center gap-1 sm:gap-2 shrink-0 min-w-0">
              <button
                type="button"
                onClick={openSidebar}
                className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center hover:bg-cream-dark rounded-xl transition-colors text-burgundy shrink-0 cursor-pointer"
                aria-label="Open navigation menu"
              >
                <Menu className="w-5 h-5 sm:w-6 sm:h-6" />
              </button>
              <Link
                to="/"
                className="text-[14px] sm:text-lg lg:text-[18px] xl:text-[18px] 2xl:text-[21px] font-serif font-black text-burgundy tracking-tight whitespace-nowrap uppercase hover:text-burgundy-light transition-colors"
              >
                Gift Gallery
              </Link>
            </div>

            <div className="hidden lg:flex flex-1 min-w-[320px] max-w-[560px]">
              <SearchBarSlot containerRef={desktopSearchRef} {...sharedSearchProps} />
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 lg:gap-1.5 xl:gap-1.5 2xl:gap-2.5 shrink-0">
              <nav
                aria-label="Primary navigation"
                className="hidden xl:flex items-center gap-2.5 2xl:gap-3.5 mr-0.5 2xl:mr-1"
              >
                <Link
                  to="/shop"
                  className={`text-[11px] 2xl:text-xs font-bold uppercase tracking-normal 2xl:tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                    location.pathname === '/shop'
                      ? 'text-burgundy underline underline-offset-4'
                      : 'text-stone-700 hover:text-burgundy'
                  }`}
                >
                  All Gifts
                </Link>
                <Link
                  to="/category/personalized"
                  className={`text-[11px] 2xl:text-xs font-bold uppercase tracking-normal 2xl:tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                    location.pathname.startsWith('/category/personalized')
                      ? 'text-burgundy underline underline-offset-4'
                      : 'text-stone-700 hover:text-burgundy'
                  }`}
                >
                  Personalized
                </Link>
                <Link
                  to="/category/hampers"
                  className={`text-[11px] 2xl:text-xs font-bold uppercase tracking-normal 2xl:tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                    location.pathname.startsWith('/category/hampers')
                      ? 'text-burgundy underline underline-offset-4'
                      : 'text-stone-700 hover:text-burgundy'
                  }`}
                >
                  Hampers
                </Link>
                <Link
                  to="/book-appointment"
                  className={`text-[11px] 2xl:text-xs font-bold uppercase tracking-normal 2xl:tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                    location.pathname === '/book-appointment'
                      ? 'text-burgundy underline underline-offset-4'
                      : 'text-stone-700 hover:text-burgundy'
                  }`}
                >
                  Appointments
                </Link>
              </nav>

              <Link
                to="/gift-studio"
                className={`inline-flex items-center justify-center gap-1 w-8 h-8 sm:w-auto sm:h-9 sm:px-2 2xl:px-2.5 rounded-xl border text-[11px] 2xl:text-xs font-bold uppercase tracking-normal 2xl:tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                  location.pathname === '/gift-studio'
                    ? 'bg-burgundy text-white border-burgundy'
                    : 'bg-cream-dark text-burgundy border-gold-light hover:bg-gold/20'
                }`}
                aria-label="Gift Concierge"
                title="Gift Concierge"
              >
                <Sparkles className="w-3.5 h-3.5 text-gold shrink-0" />
                <span className="hidden sm:inline">Concierge</span>
              </Link>

              {isAdmin && (
                <Link
                  to="/admin"
                  className={`inline-flex items-center justify-center gap-1 w-8 h-8 sm:w-auto sm:h-9 sm:px-2 2xl:px-2.5 rounded-xl border text-[11px] 2xl:text-xs font-bold uppercase tracking-normal 2xl:tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                    location.pathname === '/admin'
                      ? 'bg-burgundy text-white border-burgundy'
                      : 'bg-gold/20 text-burgundy border-gold-light hover:bg-gold/35'
                  }`}
                  aria-label="Admin Dashboard"
                  title="Admin Dashboard"
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Admin</span>
                </Link>
              )}

              {user ? (
                <Link
                  to="/profile"
                  className="inline-flex items-center gap-1 sm:gap-1.5 h-8 sm:h-9 px-1.5 sm:px-2 2xl:px-2.5 bg-cream-dark hover:bg-gold/20 border border-gold-light/80 rounded-xl text-burgundy transition-colors text-[11px] 2xl:text-xs font-bold shrink-0 whitespace-nowrap"
                  aria-label="My Profile and Loyalty Points"
                >
                  <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-burgundy shrink-0" />
                  <span className="hidden 2xl:inline max-w-[76px] truncate">
                    {user.displayName?.split(' ')[0] || 'Profile'}
                  </span>
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-gold/30 text-burgundy font-mono font-black text-[10px] sm:text-[11px] tabular-nums">
                    <Award className="w-3 h-3 text-burgundy shrink-0" />
                    {loyaltyPoints}
                  </span>
                </Link>
              ) : (
                <Link
                  to="/login"
                  className="inline-flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-9 sm:px-2 hover:bg-cream-dark rounded-xl text-stone-700 hover:text-burgundy transition-colors text-xs font-bold shrink-0 whitespace-nowrap"
                  aria-label="Account"
                  title="Account"
                >
                  <User className="w-4 h-4 text-burgundy shrink-0" />
                  <span className="hidden sm:inline xl:hidden 2xl:inline">Account</span>
                </Link>
              )}

              <Link
                to="/wishlist"
                className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center hover:bg-cream-dark rounded-xl transition-colors text-burgundy relative group shrink-0"
                aria-label="Wishlist"
                title="Wishlist"
              >
                <Heart className="w-4 h-4 sm:w-5 sm:h-5 group-hover:fill-current" />
                {wishlist.length > 0 && (
                  <span className="absolute top-1 right-1 sm:top-1.5 sm:right-1.5 w-2 h-2 bg-gold rounded-full border border-white" />
                )}
              </Link>

              <button
                type="button"
                onClick={openCart}
                className="w-9 h-9 sm:w-auto sm:min-w-[44px] sm:h-10 sm:px-2 hover:bg-cream-dark rounded-xl transition-colors relative flex items-center justify-center gap-1.5 sm:gap-2 text-burgundy group shrink-0 cursor-pointer"
                aria-label={`View Cart with ${totalItems} items`}
              >
                <div className="relative">
                  <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5 text-burgundy" />
                  {totalItems > 0 && (
                    <span className="absolute -top-2 -right-2.5 min-w-[18px] h-[18px] px-1 bg-gold text-burgundy font-black text-[10px] rounded-full flex items-center justify-center border-2 border-white shadow-xs tabular-nums">
                      {totalItems}
                    </span>
                  )}
                </div>
                <div className="hidden sm:flex flex-col items-start leading-none">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                    Cart
                  </span>
                  <span className="text-[11px] 2xl:text-xs font-mono font-bold text-burgundy tabular-nums">
                    {formatINR(subtotal)}
                  </span>
                </div>
              </button>
            </div>
          </div>

          <div className="lg:hidden pb-2.5 pt-0.5 w-full">
            <SearchBarSlot
              containerRef={mobileSearchRef}
              isCompactMobile
              {...sharedSearchProps}
            />
          </div>
        </div>
      </header>
    </>
  );
};
