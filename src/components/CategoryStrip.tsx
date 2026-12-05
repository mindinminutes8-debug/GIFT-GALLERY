import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Gift, LayoutGrid, Tag, X } from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { BUDGET_FILTERS, CATEGORIES } from '../data/storeConfig';
import { db } from '../lib/firebase';
import { Category } from '../types/store';
import { normalizeAssetPath } from '../utils/formatters';

export const CategoryStrip: React.FC = () => {
  const [categories, setCategories] = useState<Category[]>(CATEGORIES);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});
  const [allSheetOpen, setAllSheetOpen] = useState(false);

  const location = useLocation();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      try {
        const snap = await getDocs(collection(db, 'categories'));
        if (!snap.empty) {
          const map = new Map<string, Category>();
          snap.docs.forEach((docSnap) => {
            const data = docSnap.data() as Category;
            if (!data.slug || data.slug === 'flowers-cakes') return;
            const localMatch = CATEGORIES.find((c) => c.slug === data.slug);
            map.set(data.slug, {
              ...data,
              icon: typeof data.icon === 'function' ? data.icon : localMatch?.icon || Gift,
              image: normalizeAssetPath(data.image) || localMatch?.image || '',
              subcategories: data.subcategories?.length
                ? data.subcategories
                : localMatch?.subcategories || [],
            });
          });
          const merged = [
            ...CATEGORIES.map((c) => map.get(c.slug) || c),
            ...Array.from(map.values()).filter((c) => !CATEGORIES.some((loc) => loc.slug === c.slug)),
          ];
          if (merged.length > 0) setCategories(merged);
        }
      } catch {
        setCategories(CATEGORIES);
      }
    })();
  }, []);

  useEffect(() => {
    setAllSheetOpen(false);
  }, [location.pathname, location.search]);

  const scrollByDir = (dir: 'left' | 'right') => {
    if (scrollRef.current) {
      scrollRef.current.scrollBy({ left: dir === 'left' ? -280 : 280, behavior: 'smooth' });
    }
  };

  return (
    <>
      <div className="w-full max-w-full bg-cream-dark/95 backdrop-blur-xs border-b border-gold-light/40 relative lg:sticky lg:top-20 z-30 overflow-hidden">
        <div className="w-full max-w-[1600px] mx-auto relative flex items-center">
          <div className="hidden md:flex absolute left-0 top-0 bottom-0 w-16 sm:w-20 bg-gradient-to-r from-cream-dark via-cream-dark/90 to-transparent z-20 items-center justify-start pl-2 pointer-events-none">
            <button
              onClick={() => scrollByDir('left')}
              className="w-7 h-7 rounded-full bg-white border border-gold-light/80 text-burgundy hover:bg-burgundy hover:text-white hover:border-burgundy shadow-sm transition-all flex items-center justify-center pointer-events-auto active:scale-95"
              aria-label="Scroll categories left"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          <div
            ref={scrollRef}
            className="flex-1 flex items-start gap-2.5 sm:gap-5 lg:gap-6 py-2 sm:py-2.5 pl-3 sm:pl-12 pr-8 sm:pr-24 overflow-x-auto no-scrollbar scroll-smooth"
          >
            <button
              type="button"
              onClick={() => setAllSheetOpen(true)}
              className="md:hidden group flex flex-col items-center shrink-0 w-[68px] transition-transform active:scale-95"
              aria-label="View all categories"
            >
              <div className="w-12 h-12 rounded-full border-2 border-burgundy/30 bg-burgundy text-gold shadow-xs flex items-center justify-center shrink-0">
                <LayoutGrid className="w-5 h-5" />
              </div>
              <div className="mt-1.5 h-8 flex items-center justify-center w-full px-0.5">
                <span className="text-[11px] font-bold text-burgundy text-center leading-tight line-clamp-2">
                  All ({categories.length})
                </span>
              </div>
            </button>

            {categories.map((cat) => {
              const active = location.pathname.includes(`/category/${cat.slug}`);
              const IconComp = typeof cat.icon === 'function' ? cat.icon : Gift;
              return (
                <Link
                  key={cat.slug}
                  to={`/category/${cat.slug}`}
                  className="group flex flex-col items-center shrink-0 w-[72px] sm:w-[92px] transition-transform active:scale-95"
                >
                  <div
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full p-0.5 border-2 transition-all duration-300 shadow-xs flex items-center justify-center shrink-0 ${
                      active
                        ? 'border-burgundy ring-2 ring-gold/40 scale-105'
                        : 'border-gold-light/70 group-hover:border-gold bg-white'
                    }`}
                  >
                    {cat.image && !imgErrors[cat.slug] ? (
                      <img
                        src={normalizeAssetPath(cat.image)}
                        alt={cat.name}
                        loading="lazy"
                        onError={() => setImgErrors((prev) => ({ ...prev, [cat.slug]: true }))}
                        className="w-full h-full rounded-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full rounded-full bg-cream-dark flex items-center justify-center text-burgundy">
                        <IconComp className="w-5 h-5" />
                      </div>
                    )}
                  </div>
                  <div className="mt-1.5 h-8 flex items-center justify-center w-full px-0.5">
                    <span
                      className={`text-[11px] font-bold text-center leading-tight line-clamp-2 transition-colors ${
                        active ? 'text-burgundy' : 'text-stone-700 group-hover:text-burgundy'
                      }`}
                    >
                      {cat.name}
                    </span>
                  </div>
                </Link>
              );
            })}

            <div className="h-12 w-px bg-gold-light/50 shrink-0 mx-1 self-center" />

            <div className="flex items-center gap-2 shrink-0 pr-6 sm:pr-14 self-center">
              {BUDGET_FILTERS.map((b) => (
                <Link
                  key={b.slug}
                  to={`/shop?maxPrice=${b.maxPrice}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-gold/15 text-[11px] sm:text-xs font-bold text-burgundy border border-gold-light transition-all whitespace-nowrap shadow-xs active:scale-95"
                >
                  <Tag className="w-3 h-3 text-gold" />
                  {b.name}
                </Link>
              ))}
            </div>
          </div>

          <div className="md:hidden absolute right-0 top-0 bottom-0 w-7 bg-gradient-to-l from-cream-dark via-cream-dark/70 to-transparent pointer-events-none z-10" />
          <div className="hidden md:flex absolute right-0 top-0 bottom-0 w-16 sm:w-20 bg-gradient-to-l from-cream-dark via-cream-dark/90 to-transparent z-20 items-center justify-end pr-2 pointer-events-none">
            <button
              onClick={() => scrollByDir('right')}
              className="w-7 h-7 rounded-full bg-white border border-gold-light/80 text-burgundy hover:bg-burgundy hover:text-white hover:border-burgundy shadow-sm transition-all flex items-center justify-center pointer-events-auto active:scale-95"
              aria-label="Scroll categories right"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {allSheetOpen && (
          <div className="fixed inset-0 z-[130] md:hidden flex flex-col justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setAllSheetOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="relative w-full max-h-[85vh] bg-white rounded-t-3xl shadow-2xl flex flex-col z-10 overflow-hidden"
            >
              <div className="pt-3 pb-3 px-4 border-b border-gold-light/50 bg-cream-dark flex flex-col items-center">
                <div className="w-10 h-1.5 bg-stone-300 rounded-full mb-2.5" />
                <div className="w-full flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <LayoutGrid className="w-4 h-4 text-burgundy" />
                    <h3 className="font-serif font-bold text-base text-burgundy">
                      All Gift Categories ({categories.length})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAllSheetOpen(false)}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center text-stone-500 hover:text-burgundy rounded-xl"
                    aria-label="Close all categories"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                <div className="grid grid-cols-3 gap-2.5">
                  {categories.map((cat) => {
                    const active = location.pathname.includes(`/category/${cat.slug}`);
                    return (
                      <Link
                        key={cat.slug}
                        to={`/category/${cat.slug}`}
                        onClick={() => setAllSheetOpen(false)}
                        className={`rounded-2xl border p-2 flex flex-col items-center text-center transition-all active:scale-95 ${
                          active
                            ? 'bg-cream-dark border-burgundy ring-1 ring-burgundy'
                            : 'bg-white border-gold-light/70 hover:border-gold'
                        }`}
                      >
                        <div className="w-full aspect-square rounded-xl overflow-hidden bg-cream-dark mb-1.5 flex items-center justify-center">
                          {cat.image && !imgErrors[cat.slug] ? (
                            <img
                              src={normalizeAssetPath(cat.image)}
                              alt={cat.name}
                              className="w-full h-full object-cover"
                              loading="lazy"
                              onError={() =>
                                setImgErrors((prev) => ({ ...prev, [cat.slug]: true }))
                              }
                            />
                          ) : (
                            <Gift className="w-7 h-7 text-burgundy" />
                          )}
                        </div>
                        <span className="text-[11px] font-bold text-burgundy leading-tight line-clamp-2">
                          {cat.name}
                        </span>
                      </Link>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-gold-light/50 space-y-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-burgundy block">
                    Shop by Budget
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {BUDGET_FILTERS.map((b) => (
                      <Link
                        key={b.slug}
                        to={`/shop?maxPrice=${b.maxPrice}`}
                        onClick={() => setAllSheetOpen(false)}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-cream-dark border border-gold-light flex items-center justify-center gap-1.5 text-xs font-bold text-burgundy"
                      >
                        <Tag className="w-3.5 h-3.5 text-gold" />
                        {b.name}
                      </Link>
                    ))}
                  </div>
                </div>
              </div>

              <div className="p-3.5 border-t border-gold-light/50 bg-cream-dark">
                <Link
                  to="/shop"
                  onClick={() => setAllSheetOpen(false)}
                  className="btn-primary w-full py-3 text-xs"
                >
                  Browse All Gifts
                </Link>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
