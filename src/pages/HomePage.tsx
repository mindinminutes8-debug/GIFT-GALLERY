import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  ChevronRight,
  Gift,
  Heart,
  Package,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  Truck,
} from 'lucide-react';
import { ProductCard, ProductSkeletonCard } from '../components/ProductCard';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { CATEGORIES, OCCASIONS } from '../data/storeConfig';
import { subscribeActiveProducts } from '../services/productService';
import { Product } from '../types/store';

export const HomePage: React.FC = () => {
  const { isAdmin } = useAuth();
  const { showToast } = useToast();
  const [bestsellers, setBestsellers] = useState<Product[]>([]);
  const [featured, setFeatured] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setLoading(true);
    setFetchError(null);
    const unsubscribe = subscribeActiveProducts(
      (products) => {
        const best = products.filter((p) => p.isBestseller);
        setBestsellers((best.length > 0 ? best : products).slice(0, 4));
        const feat = products.filter((p) => p.isFeatured);
        setFeatured((feat.length > 0 ? feat : products).slice(0, 8));
        setFetchError(null);
        setLoading(false);
      },
      (err) => {
        setBestsellers([]);
        setFeatured([]);
        setFetchError(err?.message || 'Unable to load products from the catalog right now.');
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, [reloadKey]);

  return (
    <div className="space-y-9 sm:space-y-14 pb-12 sm:pb-20 overflow-hidden">
      {/* Hero Banner */}
      <section className="relative min-h-[340px] sm:min-h-[380px] lg:h-[52vh] lg:max-h-[460px] flex items-center overflow-hidden">
        <div className="absolute inset-0 z-0">
          <img
            src="/assets/images/luxury_wrapped_gifts_1794082410574.jpg"
            alt="Handcrafted Luxury Gifts and Hampers"
            className="w-full h-full object-cover object-center scale-102"
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-burgundy/90 via-burgundy/75 to-burgundy/55 z-10" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent z-10" />
        </div>

        <div className="relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full py-8 sm:py-10">
          <div className="max-w-2xl space-y-3 sm:space-y-4">
            <p className="text-gold text-[10px] sm:text-xs font-bold uppercase tracking-[0.2em]">
              Premium Artisanal Gifts
            </p>
            <h1 className="text-[28px] sm:text-[38px] md:text-[44px] lg:text-[50px] font-serif font-black text-white leading-[1.12] tracking-tight text-balance">
              Find the Perfect Gift for <span className="text-gold">Every Occasion</span>
            </h1>
            <p className="text-white/90 text-xs sm:text-base font-medium leading-relaxed max-w-lg">
              Handcrafted gifts &amp; curated hampers • Express delivery across India
            </p>
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3.5 pt-1 sm:pt-2">
              <Link
                to="/shop"
                className="min-h-[44px] px-5 sm:px-8 py-3 bg-gold text-burgundy font-bold text-xs sm:text-base rounded-xl hover:bg-gold-light transition-all flex items-center justify-center gap-2 shadow-lg shadow-black/20 active:scale-95"
              >
                Shop All Gifts
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/category/personalized"
                className="min-h-[44px] px-4 sm:px-8 py-3 border-2 border-white text-white font-bold text-xs sm:text-base rounded-xl hover:bg-white hover:text-burgundy transition-all flex items-center justify-center gap-2 backdrop-blur-xs shadow-md active:scale-95"
              >
                Personalized Gifts
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Occasions Pill Strip */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 -mt-5 sm:-mt-8 relative z-20">
        <div className="bg-white/95 backdrop-blur-md rounded-2xl border border-gold-light/80 p-2.5 sm:p-4 shadow-lg shadow-burgundy/5">
          <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto no-scrollbar scroll-smooth">
            <span className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-burgundy shrink-0 pl-1 mr-0.5 sm:mr-1">
              Occasions:
            </span>
            {OCCASIONS.map((occ) => (
              <Link
                key={occ.slug}
                to={`/shop?occasion=${encodeURIComponent(occ.slug)}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-full bg-cream-dark hover:bg-burgundy text-stone-800 hover:text-white font-bold text-xs sm:text-sm border border-gold-light/60 transition-all shrink-0 active:scale-95 shadow-xs"
              >
                <span>{occ.name}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Shop by Category 3-column grid */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-1 sm:pt-2">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 sm:gap-3 mb-5 sm:mb-8">
          <div>
            <div className="flex items-center gap-2 text-gold mb-1">
              <Gift className="w-4 h-4" />
              <span className="text-xs font-bold uppercase tracking-wider text-gold">
                Browse Collections
              </span>
            </div>
            <h2 className="text-xl sm:text-3xl font-serif font-black text-burgundy uppercase">
              Shop by Category
            </h2>
          </div>
          <Link
            to="/shop"
            className="text-xs sm:text-sm font-bold text-burgundy hover:text-gold flex items-center gap-1"
          >
            View all categories <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-4 lg:gap-5">
          {CATEGORIES.map((cat) => (
            <Link
              key={cat.slug}
              to={`/category/${cat.slug}`}
              className="group bg-white rounded-xl sm:rounded-2xl border border-gold-light/60 p-1.5 sm:p-2.5 hover:border-gold hover:shadow-xl transition-all duration-300 flex flex-col items-center text-center shadow-xs"
            >
              <div className="w-full aspect-square sm:aspect-[16/10] rounded-lg sm:rounded-xl overflow-hidden bg-cream-dark mb-1.5 sm:mb-2 relative">
                <img
                  src={cat.image}
                  className="w-full h-full object-cover group-hover:scale-108 transition-transform duration-500"
                  alt={cat.name}
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-burgundy/10 group-hover:bg-burgundy/0 transition-colors" />
              </div>
              <h3 className="text-[11px] sm:text-sm font-bold text-stone-800 group-hover:text-burgundy transition-colors leading-tight px-0.5">
                {cat.name}
              </h3>
              <span className="hidden sm:block text-[10px] text-stone-500 font-medium mt-0.5">
                {cat.subcategories.length} subcategories
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Value Promises Strip */}
      <section className="bg-cream-dark py-7 sm:py-10 border-y border-gold-light/40">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 grid grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-8">
          {[
            { icon: ShieldCheck, title: '100% Secure Checkout', desc: 'Pay securely by UPI. Delivery is free.' },
            {
              icon: Truck,
              title: 'Free Pan-India Delivery',
              desc: 'Tracked dispatch from Mumbai',
            },
            { icon: Sparkles, title: 'Easy Replacements', desc: 'Damage replacement guarantee' },
            { icon: Gift, title: 'Complimentary Wrap', desc: 'Gift card & message included' },
          ].map((item, idx) => (
            <div key={idx} className="flex items-start sm:items-center gap-2.5 sm:gap-4">
              <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl bg-white border border-gold-light flex items-center justify-center shrink-0 text-burgundy shadow-xs">
                <item.icon className="w-4 h-4 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <h4 className="font-bold text-xs sm:text-sm text-burgundy leading-snug">
                  {item.title}
                </h4>
                <p className="text-[10px] sm:text-xs text-stone-600 leading-snug">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Bestsellers */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 mb-5 sm:mb-8">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-gold">
              <Star className="w-4 h-4 fill-current" />
              <span className="text-xs font-bold uppercase tracking-wider text-gold">Popular</span>
            </div>
            <h2 className="text-xl sm:text-3xl font-serif font-black text-burgundy uppercase">
              Bestsellers
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 max-w-md">
              Our highest rated gifts loved by customers across India.
            </p>
          </div>
          <Link
            to="/shop?sort=popular"
            className="btn-primary py-2.5 px-5 text-xs sm:text-sm self-start sm:self-auto"
          >
            View all bestsellers
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
          {loading ? (
            [0, 1, 2, 3].map((idx) => <ProductSkeletonCard key={idx} />)
          ) : fetchError ? (
            <div className="col-span-full py-10 sm:py-12 px-5 sm:px-6 bg-red-50 rounded-2xl sm:rounded-3xl border border-red-200 text-center space-y-3">
              <AlertCircle className="w-9 h-9 text-red-600 mx-auto" />
              <h3 className="text-lg font-serif font-bold text-burgundy">
                Could Not Load Products
              </h3>
              <p className="text-xs sm:text-sm text-red-700 max-w-md mx-auto">{fetchError}</p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="btn-primary inline-flex items-center gap-2 py-2.5 px-6 text-xs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Try Again
              </button>
            </div>
          ) : bestsellers.length > 0 ? (
            bestsellers.slice(0, 4).map((p) => <ProductCard key={p.id} product={p} />)
          ) : (
            <div className="col-span-full py-10 sm:py-12 px-5 sm:px-6 bg-cream-dark rounded-2xl sm:rounded-3xl border border-gold-light/60 text-center space-y-3">
              <Package className="w-9 h-9 text-gold mx-auto" />
              <h3 className="text-lg font-serif font-bold text-burgundy">
                No Bestsellers Published Yet
              </h3>
              <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
                Our storefront catalog is ready for your real products and pricing.
              </p>
              {isAdmin && (
                <Link to="/admin" className="btn-primary inline-flex py-2.5 px-6 text-xs">
                  Add Real Products in Admin
                </Link>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Personalized Feature Banner */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="relative rounded-2xl sm:rounded-3xl overflow-hidden bg-burgundy group">
          <div className="absolute inset-0">
            <img
              src="/assets/images/cat_personalized_1794043455837.jpg"
              className="w-full h-full object-cover opacity-25 group-hover:scale-105 transition-transform duration-1000"
              alt="Personalized gifts"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-burgundy via-burgundy/80 to-transparent" />
          </div>

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8 lg:gap-12 items-center p-5 sm:p-10 lg:p-12">
            <div className="space-y-3.5 sm:space-y-5">
              <span className="text-gold text-xs font-black uppercase tracking-widest">
                Custom Creations
              </span>
              <h2 className="text-xl sm:text-3xl md:text-4xl font-serif font-black text-white leading-tight">
                Personalized Gifts Made Just for Them
              </h2>
              <p className="text-white/80 text-xs sm:text-sm leading-relaxed max-w-md">
                Add custom names, anniversary dates, and heartfelt messages. Choose from customized
                mugs, engraved photo frames, wooden name plates, cushions, and keychains.
              </p>
              <div className="flex flex-wrap gap-2.5 sm:gap-3 pt-1">
                <Link
                  to="/category/personalized"
                  className="btn-secondary py-2.5 sm:py-3 px-5 sm:px-6 text-xs sm:text-sm"
                >
                  Shop Personalized Gifts
                  <ChevronRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/shop?maxPrice=499"
                  className="min-h-[44px] flex items-center px-4 sm:px-5 py-2.5 sm:py-3 rounded-xl border border-white/30 text-white text-xs sm:text-sm font-bold hover:bg-white hover:text-burgundy transition-all"
                >
                  Under ₹499
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <div className="aspect-[3/4] rounded-2xl overflow-hidden border border-white/20 shadow-xl translate-y-2 sm:translate-y-6">
                <img
                  src="/assets/images/product_name_plate_gold_1794077850993.jpg"
                  className="w-full h-full object-cover"
                  alt="Personalized Name Plate"
                />
              </div>
              <div className="aspect-[3/4] rounded-2xl overflow-hidden border border-white/20 shadow-xl">
                <img
                  src="/assets/images/product_candle_gold_1794042641125.jpg"
                  className="w-full h-full object-cover"
                  alt="Personalized Candle"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* All Gifts / Featured Collection */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between mb-5 sm:mb-8">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-gold block mb-0.5">
              Our Collection
            </span>
            <h2 className="text-xl sm:text-3xl font-serif font-bold text-burgundy uppercase">
              All Gifts
            </h2>
          </div>
          <Link
            to="/shop"
            className="text-xs sm:text-sm font-bold text-burgundy hover:text-gold flex items-center gap-1"
          >
            View all <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
          {loading ? (
            [0, 1, 2, 3, 4, 5, 6, 7].map((idx) => <ProductSkeletonCard key={idx} />)
          ) : fetchError ? (
            <div className="col-span-full py-10 sm:py-12 px-5 sm:px-6 bg-red-50 rounded-2xl sm:rounded-3xl border border-red-200 text-center space-y-3">
              <AlertCircle className="w-9 h-9 text-red-600 mx-auto" />
              <h3 className="text-lg font-serif font-bold text-burgundy">
                Could Not Load Catalog
              </h3>
              <p className="text-xs sm:text-sm text-red-700 max-w-md mx-auto">{fetchError}</p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="btn-primary inline-flex items-center gap-2 py-2.5 px-6 text-xs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Loading Products
              </button>
            </div>
          ) : featured.length > 0 ? (
            featured.map((p) => <ProductCard key={p.id} product={p} />)
          ) : (
            <div className="col-span-full py-10 sm:py-12 px-5 sm:px-6 bg-cream-dark rounded-2xl sm:rounded-3xl border border-gold-light/60 text-center space-y-3">
              <Gift className="w-9 h-9 text-gold mx-auto" />
              <h3 className="text-lg font-serif font-bold text-burgundy">Store Catalog is Empty</h3>
              <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
                Add your store's products and prices from the Admin Panel to showcase them here.
              </p>
              {isAdmin ? (
                <Link to="/admin" className="btn-primary inline-flex py-2.5 px-6 text-xs">
                  Open Admin Panel
                </Link>
              ) : (
                <Link to="/contact" className="btn-primary inline-flex py-2.5 px-6 text-xs">
                  Inquire via WhatsApp or Call
                </Link>
              )}
            </div>
          )}
        </div>

        <div className="mt-8 sm:mt-10 text-center">
          <Link to="/shop" className="btn-primary inline-flex py-3 px-8 text-xs sm:text-sm">
            Explore All Gifts
            <ArrowRight className="w-4 h-4 ml-2" />
          </Link>
        </div>
      </section>

      {/* Newsletter Stay Connected */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="bg-burgundy rounded-2xl sm:rounded-3xl p-5 sm:p-12 md:p-14 text-center space-y-4 relative overflow-hidden">
          <div className="max-w-lg mx-auto space-y-3 relative z-10 text-white">
            <h2 className="text-xl sm:text-3xl font-serif font-black uppercase">Stay Connected</h2>
            <p className="text-white/80 text-xs sm:text-sm">
              Subscribe to receive updates on new gift arrivals, festival discounts, and special
              offers.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                showToast('Thank you for subscribing to Gift Gallery updates!');
                e.currentTarget.reset();
              }}
              className="flex flex-col sm:flex-row gap-2.5 pt-2"
            >
              <input
                type="email"
                placeholder="Enter your email address"
                className="flex-1 min-h-[44px] bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white placeholder:text-white/40 focus:ring-2 focus:ring-gold outline-none text-base sm:text-sm"
                required
              />
              <button
                type="submit"
                className="btn-secondary h-auto py-3 px-6 text-xs sm:text-sm whitespace-nowrap"
              >
                Subscribe
              </button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
};
