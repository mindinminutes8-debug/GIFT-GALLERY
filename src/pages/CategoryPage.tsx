import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, ArrowRight, LayoutGrid, RefreshCw, Tag } from 'lucide-react';
import { ProductCard, ProductSkeletonCard } from '../components/ProductCard';
import { BUDGET_FILTERS, CATEGORIES } from '../data/storeConfig';
import { subscribeActiveProducts } from '../services/productService';
import { Product } from '../types/store';
import { cn } from '../utils/formatters';

export const CategoryPage: React.FC = () => {
  const { categorySlug, subcategorySlug } = useParams<{
    categorySlug: string;
    subcategorySlug?: string;
  }>();
  const [products, setProducts] = useState<Product[]>([]);
  const [sort, setSort] = useState('popular');
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const currentCategory = CATEGORIES.find((c) => c.slug === categorySlug);
  const currentSubcategory = currentCategory?.subcategories.find(
    (s) => s.slug === subcategorySlug
  );
  const parentSubcategory = currentSubcategory?.parentSlug
    ? currentCategory?.subcategories.find((s) => s.slug === currentSubcategory.parentSlug)
    : undefined;

  useEffect(() => {
    setLoading(true);
    setFetchError(null);
    const matchingSubSlugs = new Set<string>();
    if (subcategorySlug) {
      matchingSubSlugs.add(subcategorySlug);
      currentCategory?.subcategories.forEach((s) => {
        if (s.parentSlug === subcategorySlug) {
          matchingSubSlugs.add(s.slug);
        }
      });
    }

    const unsub = subscribeActiveProducts(
      (list) => {
        const filtered = list.filter((p) => {
          if (!categorySlug) return true;

          const matchesPrimaryCategory =
            categorySlug === 'personalized' && !subcategorySlug
              ? p.categorySlug === 'personalized' || Boolean(p.isPersonalized)
              : p.categorySlug === categorySlug;
          const matchesPrimarySub =
            !subcategorySlug || matchingSubSlugs.has(p.subcategorySlug || '');
          if (matchesPrimaryCategory && matchesPrimarySub) {
            return true;
          }

          if (p.additionalCategories && p.additionalCategories.length > 0) {
            return p.additionalCategories.some((extra) => {
              if (extra.categorySlug !== categorySlug) return false;
              if (!subcategorySlug) return true;
              return matchingSubSlugs.has(extra.subcategorySlug || '');
            });
          }

          return false;
        });
        setProducts(filtered);
        setFetchError(null);
        setLoading(false);
      },
      (err) => {
        setProducts([]);
        setFetchError(err?.message || 'Failed to load category products from Supabase.');
        setLoading(false);
      }
    );
    return () => unsub();
  }, [categorySlug, subcategorySlug, currentCategory, reloadKey]);

  const sortedProducts = useMemo(() => {
    const copy = [...products];
    if (sort === 'price-low') return copy.sort((a, b) => a.price - b.price);
    if (sort === 'price-high') return copy.sort((a, b) => b.price - a.price);
    if (sort === 'rating') return copy.sort((a, b) => (b.rating || 5) - (a.rating || 5));
    if (sort === 'newest')
      return copy.sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
    return copy.sort(
      (a, b) => (b.isBestseller ? 1 : 0) - (a.isBestseller ? 1 : 0) || b.reviewCount - a.reviewCount
    );
  }, [products, sort]);

  return (
    <div className="pb-16 sm:pb-24">
      {/* Category Header */}
      <div className="relative bg-burgundy text-white py-10 sm:py-16 overflow-hidden">
        {currentCategory && (
          <img
            src={currentCategory.image}
            alt={currentCategory.name}
            className="absolute inset-0 w-full h-full object-cover opacity-20"
          />
        )}
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-2.5 sm:space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-gold">
            <Link to="/" className="hover:underline">
              Home
            </Link>
            <span>/</span>
            <Link to="/shop" className="hover:underline">
              Shop
            </Link>
            {currentCategory && (
              <>
                <span>/</span>
                <Link to={`/category/${currentCategory.slug}`} className="hover:underline">
                  {currentCategory.name}
                </Link>
              </>
            )}
            {parentSubcategory && currentCategory && (
              <>
                <span>/</span>
                <Link
                  to={`/category/${currentCategory.slug}/${parentSubcategory.slug}`}
                  className="hover:underline"
                >
                  {parentSubcategory.name}
                </Link>
              </>
            )}
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-black uppercase tracking-tight">
            {currentSubcategory?.name || currentCategory?.name || 'Curated Wing'}
          </h1>
          <p className="text-white/80 text-xs sm:text-base max-w-2xl">
            {currentCategory?.description ||
              'Explore our handcrafted treasures and thoughtful gifting selections.'}
          </p>
        </div>
      </div>

      {/* Mobile Subcategories Strip */}
      {currentCategory && currentCategory.subcategories.length > 0 && (
        <div className="lg:hidden max-w-7xl mx-auto px-3 pt-4">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <Link
              to={`/category/${currentCategory.slug}`}
              className={cn(
                'px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap border transition-all',
                !subcategorySlug
                  ? 'bg-burgundy text-white border-burgundy'
                  : 'bg-white text-stone-700 border-gold-light'
              )}
            >
              All {currentCategory.name}
            </Link>
            {currentCategory.subcategories.map((sub) => (
              <Link
                key={sub.slug}
                to={`/category/${currentCategory.slug}/${sub.slug}`}
                className={cn(
                  'px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap border transition-all',
                  subcategorySlug === sub.slug
                    ? 'bg-burgundy text-white border-burgundy'
                    : 'bg-white text-stone-700 border-gold-light'
                )}
              >
                {sub.name}
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Main Layout */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-6 sm:pt-10">
        <div className="flex flex-col lg:flex-row gap-8 lg:gap-10">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:block w-72 shrink-0 space-y-6">
            {currentCategory && (
              <div className="bg-white p-5 rounded-2xl border border-gold-light/60 space-y-3">
                <h4 className="text-xs font-black uppercase tracking-[0.2em] text-burgundy">
                  Sub-Collections
                </h4>
                <div className="space-y-1">
                  <Link
                    to={`/category/${currentCategory.slug}`}
                    className={cn(
                      'min-h-[44px] flex items-center px-3 py-2 text-sm rounded-xl transition-all',
                      subcategorySlug
                        ? 'text-stone-800 hover:text-burgundy hover:bg-cream-dark font-medium'
                        : 'bg-burgundy text-white font-bold'
                    )}
                  >
                    All {currentCategory.name}
                  </Link>
                  {currentCategory.subcategories.map((sub) => (
                    <Link
                      key={sub.slug}
                      to={`/category/${currentCategory.slug}/${sub.slug}`}
                      className={cn(
                        'min-h-[44px] flex items-center py-2 text-sm rounded-xl transition-all',
                        sub.parentSlug ? 'pl-6 pr-3 text-[13px]' : 'px-3',
                        subcategorySlug === sub.slug
                          ? 'bg-burgundy text-white font-bold'
                          : 'text-stone-800 hover:text-burgundy hover:bg-cream-dark font-medium'
                      )}
                    >
                      {sub.parentSlug && (
                        <span className="mr-1.5 opacity-60" aria-hidden="true">
                          &rsaquo;
                        </span>
                      )}
                      {sub.name}
                    </Link>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white p-5 rounded-2xl border border-gold-light/60 space-y-3">
              <h4 className="text-xs font-black uppercase tracking-[0.2em] text-burgundy">
                Budget Shortcuts
              </h4>
              <div className="space-y-2">
                {BUDGET_FILTERS.map((b) => (
                  <Link
                    key={b.slug}
                    to={`/shop?category=${currentCategory?.slug || ''}&maxPrice=${b.maxPrice}`}
                    className="min-h-[44px] flex items-center justify-between px-3 py-2 bg-cream-dark hover:bg-gold/15 rounded-xl text-xs font-bold text-burgundy border border-gold-light/60 transition-all"
                  >
                    <span className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-gold" />
                      {b.name}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-stone-400" />
                  </Link>
                ))}
              </div>
            </div>
          </aside>

          {/* Product Grid */}
          <div className="flex-1 space-y-5 sm:space-y-8">
            <div className="flex items-center justify-between gap-3 pb-3 sm:pb-6 border-b border-gold-light/40">
              <span className="text-xs sm:text-sm font-bold text-stone-700">
                Showing {sortedProducts.length}{' '}
                {sortedProducts.length === 1 ? 'product' : 'products'}
              </span>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="hidden sm:inline text-xs font-bold text-stone-500 uppercase">
                    Sort:
                  </span>
                  <select
                    className="min-h-[40px] bg-cream-dark border border-gold-light rounded-xl px-3 py-2 text-xs font-bold text-burgundy outline-none cursor-pointer"
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="popular">Popularity</option>
                    <option value="newest">New Arrivals</option>
                    <option value="price-low">Price: Low to High</option>
                    <option value="price-high">Price: High to Low</option>
                    <option value="rating">Top Rated</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-5 lg:gap-6">
              <AnimatePresence mode="popLayout">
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
                ) : sortedProducts.length > 0 ? (
                  sortedProducts.map((product, idx) => (
                    <motion.div
                      key={product.id}
                      initial={{ opacity: 0, y: 15 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.04 }}
                    >
                      <ProductCard product={product} />
                    </motion.div>
                  ))
                ) : (
                  <div className="col-span-full py-16 sm:py-20 flex flex-col items-center justify-center text-center space-y-4 bg-cream-dark rounded-2xl sm:rounded-3xl border border-gold-light/60 p-6 sm:p-8">
                    <LayoutGrid className="w-12 h-12 sm:w-14 sm:h-14 text-gold-light" />
                    <div className="space-y-1">
                      <h3 className="text-lg sm:text-xl font-serif font-black text-burgundy uppercase">
                        No products found
                      </h3>
                      <p className="text-xs sm:text-sm text-stone-600 max-w-sm">
                        We're updating our collection for this category. Check back shortly!
                      </p>
                    </div>
                    <Link to="/shop" className="btn-primary py-2.5 px-6 text-sm">
                      View All Gifts
                    </Link>
                  </div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
