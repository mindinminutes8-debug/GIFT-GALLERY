import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Filter, LayoutGrid, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import { ProductCard, ProductSkeletonCard } from '../components/ProductCard';
import { useAuth } from '../contexts/AuthContext';
import { BUDGET_FILTERS, CATEGORIES, OCCASIONS } from '../data/storeConfig';
import { subscribeActiveProducts } from '../services/productService';
import { Product } from '../types/store';
import { filterProductsForSearch, matchesCategoryFilter } from '../utils/search';

const RECIPIENTS = [
  'Parents',
  'Friends',
  'Partners / Spouse',
  'Kids',
  'Corporate / Colleagues',
  'Home & Living',
];

export const ShopPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAdmin } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [sort, setSort] = useState(searchParams.get('sort') || 'featured');

  const queryText = searchParams.get('q') || '';
  const selectedCategory = searchParams.get('category') || 'All';
  const selectedRecipient = searchParams.get('recipient') || 'All';
  const selectedOccasion = searchParams.get('occasion') || 'All';
  const maxPriceParam = searchParams.get('maxPrice');
  const maxPrice = maxPriceParam ? Number(maxPriceParam) : null;

  useEffect(() => {
    setLoading(true);
    setFetchError(null);
    const unsub = subscribeActiveProducts(
      (list) => {
        setProducts(list);
        setFetchError(null);
        setLoading(false);
      },
      (err) => {
        setProducts([]);
        setFetchError(err?.message || 'Failed to load products from Supabase.');
        setLoading(false);
      }
    );
    return () => unsub();
  }, [reloadKey]);

  const updateParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'All') {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    setSearchParams(next);
  };

  const resetAllFilters = () => {
    setSearchParams({});
    setSort('featured');
  };

  const filteredProducts = useMemo(() => {
    const searchMatched = queryText.trim()
      ? filterProductsForSearch(products, queryText, selectedCategory)
      : products.filter((p) => matchesCategoryFilter(p, selectedCategory));

    const list = searchMatched.filter((p) => {
      if (maxPrice !== null && p.price > maxPrice) return false;
      if (
        selectedRecipient !== 'All' &&
        !(p.recipient || []).some((r) => r.toLowerCase().includes(selectedRecipient.toLowerCase()))
      ) {
        return false;
      }
      if (
        selectedOccasion !== 'All' &&
        !(p.occasion || []).some((o) => o.toLowerCase().includes(selectedOccasion.toLowerCase()))
      ) {
        return false;
      }
      return true;
    });

    if (sort === 'price-low') return [...list].sort((a, b) => a.price - b.price);
    if (sort === 'price-high') return [...list].sort((a, b) => b.price - a.price);
    if (sort === 'rating') return [...list].sort((a, b) => (b.rating || 5) - (a.rating || 5));
    if (sort === 'popular')
      return [...list].sort(
        (a, b) => (b.isBestseller ? 1 : 0) - (a.isBestseller ? 1 : 0) || b.reviewCount - a.reviewCount
      );
    if (sort === 'newest')
      return [...list].sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
    return [...list].sort((a, b) => (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0));
  }, [products, selectedCategory, maxPrice, selectedRecipient, selectedOccasion, queryText, sort]);

  const activeFilterCount =
    (selectedCategory !== 'All' ? 1 : 0) +
    (selectedOccasion !== 'All' ? 1 : 0) +
    (selectedRecipient !== 'All' ? 1 : 0) +
    (maxPrice !== null ? 1 : 0) +
    (queryText ? 1 : 0);

  const FilterControls = () => (
    <div className="space-y-6">
      <div className="space-y-2.5">
        <h4 className="text-xs font-black uppercase tracking-[0.2em] text-burgundy">Categories</h4>
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => updateParam('category', 'All')}
            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-all ${
              selectedCategory === 'All'
                ? 'bg-burgundy text-white'
                : 'text-stone-700 hover:bg-cream-dark'
            }`}
          >
            All Categories
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              onClick={() => updateParam('category', cat.slug)}
              className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-all ${
                selectedCategory === cat.slug
                  ? 'bg-burgundy text-white'
                  : 'text-stone-700 hover:bg-cream-dark'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2.5">
        <h4 className="text-xs font-black uppercase tracking-[0.2em] text-burgundy">Budget</h4>
        <div className="space-y-1.5">
          {BUDGET_FILTERS.map((b) => (
            <button
              key={b.slug}
              type="button"
              onClick={() =>
                updateParam('maxPrice', maxPrice === b.maxPrice ? null : String(b.maxPrice))
              }
              className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
                maxPrice === b.maxPrice
                  ? 'bg-gold text-burgundy border-gold'
                  : 'bg-cream-dark/70 text-stone-700 border-gold-light/60 hover:border-gold'
              }`}
            >
              {b.name}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2.5">
        <h4 className="text-xs font-black uppercase tracking-[0.2em] text-burgundy">Occasion</h4>
        <div className="flex flex-wrap gap-1.5">
          {OCCASIONS.map((occ) => (
            <button
              key={occ.slug}
              type="button"
              onClick={() =>
                updateParam('occasion', selectedOccasion === occ.slug ? 'All' : occ.slug)
              }
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all ${
                selectedOccasion === occ.slug
                  ? 'bg-burgundy text-white border-burgundy'
                  : 'bg-white text-stone-700 border-gold-light hover:border-burgundy'
              }`}
            >
              {occ.name}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2.5">
        <h4 className="text-xs font-black uppercase tracking-[0.2em] text-burgundy">Recipient</h4>
        <div className="flex flex-wrap gap-1.5">
          {RECIPIENTS.map((rec) => (
            <button
              key={rec}
              type="button"
              onClick={() => updateParam('recipient', selectedRecipient === rec ? 'All' : rec)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all ${
                selectedRecipient === rec
                  ? 'bg-burgundy text-white border-burgundy'
                  : 'bg-white text-stone-700 border-gold-light hover:border-burgundy'
              }`}
            >
              {rec}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div className="pb-16 sm:pb-24">
      <div className="bg-burgundy text-white py-10 sm:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-2 sm:space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-gold">
            <Link to="/" className="hover:underline">
              Home
            </Link>
            <span>/</span>
            <span>Catalog</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-black uppercase tracking-tight">
            {queryText ? `Search: "${queryText}"` : 'Explore All Gifts'}
          </h1>
          <p className="text-white/75 text-xs sm:text-sm max-w-2xl">
            Curated artisanal gifts, keepsakes, hampers, and home treasures delivered across India.
          </p>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-6 sm:pt-10">
        <div className="flex flex-col lg:flex-row gap-8 lg:gap-10">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:block w-72 shrink-0">
            <div className="sticky top-48 bg-white rounded-3xl border border-gold-light/70 p-6 shadow-xs space-y-6">
              <div className="flex items-center justify-between border-b border-gold-light/50 pb-4">
                <div className="flex items-center gap-2 text-burgundy">
                  <Filter className="w-4 h-4 text-gold" />
                  <h3 className="text-sm font-black uppercase tracking-widest">Filters</h3>
                </div>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="text-xs font-bold text-burgundy hover:text-gold underline"
                  >
                    Clear All
                  </button>
                )}
              </div>
              <FilterControls />
            </div>
          </aside>

          {/* Main Grid */}
          <div className="flex-1 min-w-0 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gold-light/50">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMobileFilterOpen(true)}
                  className="lg:hidden min-h-[40px] px-3.5 py-2 bg-white border border-gold-light rounded-xl text-xs font-bold text-burgundy flex items-center gap-2 shadow-xs"
                >
                  <SlidersHorizontal className="w-4 h-4 text-gold" />
                  <span>Filters</span>
                  {activeFilterCount > 0 && (
                    <span className="w-5 h-5 rounded-full bg-burgundy text-white text-[10px] flex items-center justify-center">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
                <span className="text-xs sm:text-sm font-bold text-stone-700">
                  Showing {filteredProducts.length}{' '}
                  {filteredProducts.length === 1 ? 'product' : 'products'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs font-bold text-stone-500 uppercase">
                  Sort:
                </span>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                  className="min-h-[40px] bg-cream-dark border border-gold-light rounded-xl px-3 py-2 text-xs font-bold text-burgundy outline-none cursor-pointer"
                >
                  <option value="featured">Featured</option>
                  <option value="popular">Popularity</option>
                  <option value="newest">New Arrivals</option>
                  <option value="price-low">Price: Low to High</option>
                  <option value="price-high">Price: High to Low</option>
                  <option value="rating">Top Rated</option>
                </select>
              </div>
            </div>

            {activeFilterCount > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {selectedCategory !== 'All' && (
                  <button
                    type="button"
                    onClick={() => updateParam('category', null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-burgundy text-white text-xs font-bold"
                  >
                    <span>
                      {CATEGORIES.find((c) => c.slug === selectedCategory)?.name || selectedCategory}
                    </span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {maxPrice !== null && (
                  <button
                    type="button"
                    onClick={() => updateParam('maxPrice', null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gold text-burgundy text-xs font-bold"
                  >
                    <span>Under ₹{maxPrice}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {selectedOccasion !== 'All' && (
                  <button
                    type="button"
                    onClick={() => updateParam('occasion', null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cream-dark border border-gold-light text-burgundy text-xs font-bold"
                  >
                    <span>Occasion: {selectedOccasion}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {selectedRecipient !== 'All' && (
                  <button
                    type="button"
                    onClick={() => updateParam('recipient', null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cream-dark border border-gold-light text-burgundy text-xs font-bold"
                  >
                    <span>For: {selectedRecipient}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {queryText && (
                  <button
                    type="button"
                    onClick={() => updateParam('q', null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cream-dark border border-gold-light text-burgundy text-xs font-bold"
                  >
                    <span>"{queryText}"</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-5 lg:gap-6">
              {loading ? (
                [0, 1, 2, 3, 4, 5].map((idx) => <ProductSkeletonCard key={idx} />)
              ) : fetchError ? (
                <div className="col-span-full py-16 sm:py-20 flex flex-col items-center justify-center text-center space-y-4 bg-red-50 rounded-2xl sm:rounded-3xl border border-red-200 p-6 sm:p-8">
                  <AlertCircle className="w-12 h-12 sm:w-14 sm:h-14 text-red-600" />
                  <div className="space-y-1">
                    <h3 className="text-lg sm:text-xl font-serif font-black text-burgundy uppercase">
                      Unable to Load Products
                    </h3>
                    <p className="text-xs sm:text-sm text-red-700 max-w-md">{fetchError}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReloadKey((k) => k + 1)}
                    className="btn-primary inline-flex items-center gap-2 py-2.5 px-6 text-sm"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Retry
                  </button>
                </div>
              ) : filteredProducts.length > 0 ? (
                filteredProducts.map((p) => <ProductCard key={p.id} product={p} />)
              ) : (
                <div className="col-span-full py-16 sm:py-20 flex flex-col items-center justify-center text-center space-y-4 bg-cream-dark rounded-2xl sm:rounded-3xl border border-gold-light/60 p-6 sm:p-8">
                  <LayoutGrid className="w-12 h-12 sm:w-14 sm:h-14 text-gold-light" />
                  <div className="space-y-1">
                    <h3 className="text-lg sm:text-xl font-serif font-black text-burgundy">
                      {queryText.trim()
                        ? `No gifts found for '${queryText.trim()}'. Try another word.`
                        : 'No matching gifts found'}
                    </h3>
                    <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
                      {products.length === 0
                        ? 'Our storefront catalog is currently being curated.'
                        : queryText.trim()
                        ? 'Try checking your spelling, switching the category to All, or clearing active filters.'
                        : 'Try removing a filter or broadening your price range.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={resetAllFilters}
                        className="btn-primary py-2.5 px-6 text-sm"
                      >
                        Reset All Filters
                      </button>
                    )}
                    {isAdmin && products.length === 0 && (
                      <Link to="/admin" className="btn-secondary py-2.5 px-6 text-sm">
                        Add Products in Admin
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Filter Sheet */}
      <AnimatePresence>
        {mobileFilterOpen && (
          <div className="fixed inset-0 z-[150] lg:hidden flex flex-col justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileFilterOpen(false)}
              className="absolute inset-0 bg-burgundy/40 backdrop-blur-xs"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="relative bg-white rounded-t-3xl border-t border-gold-light shadow-2xl max-h-[85vh] flex flex-col"
            >
              <div className="px-5 py-4 border-b border-gold-light flex items-center justify-between">
                <div className="flex items-center gap-2 text-burgundy">
                  <SlidersHorizontal className="w-4 h-4 text-gold" />
                  <h3 className="font-serif font-bold text-base uppercase">Filter Gifts</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileFilterOpen(false)}
                  aria-label="Close filters"
                  className="p-2 hover:bg-cream-dark rounded-xl"
                >
                  <X className="w-5 h-5 text-burgundy" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-5">
                <FilterControls />
              </div>
              <div className="p-4 border-t border-gold-light bg-cream flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    resetAllFilters();
                    setMobileFilterOpen(false);
                  }}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-white border border-gold-light text-xs font-bold text-burgundy"
                >
                  Clear All
                </button>
                <button
                  type="button"
                  onClick={() => setMobileFilterOpen(false)}
                  className="flex-2 min-h-[46px] btn-primary py-2.5 px-6 text-xs"
                >
                  View {filteredProducts.length} Results
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
