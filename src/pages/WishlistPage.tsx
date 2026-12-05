import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, Heart, RefreshCw } from 'lucide-react';
import { ProductCard, ProductSkeletonCard } from '../components/ProductCard';
import { useWishlist } from '../contexts/WishlistContext';
import { subscribeActiveProducts } from '../services/productService';
import { Product } from '../types/store';

export const WishlistPage: React.FC = () => {
  const { wishlist } = useWishlist();
  const [savedProducts, setSavedProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (wishlist.length === 0) {
      setSavedProducts([]);
      setFetchError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setFetchError(null);
    const unsub = subscribeActiveProducts(
      (all) => {
        setSavedProducts(all.filter((p) => wishlist.includes(p.id)));
        setFetchError(null);
        setLoading(false);
      },
      (err) => {
        setSavedProducts([]);
        setFetchError(err?.message || 'Failed to load saved products from Supabase.');
        setLoading(false);
      }
    );
    return () => unsub();
  }, [wishlist, reloadKey]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 md:py-16">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-gold-light pb-6 sm:pb-8 mb-8 sm:mb-10">
        <div className="space-y-1.5">
          <span className="text-[11px] font-black uppercase tracking-[0.25em] text-gold">
            Curated Favorites
          </span>
          <h1 className="text-2xl sm:text-4xl font-serif font-black text-burgundy">
            Your Saved Gifts
          </h1>
          <p className="text-xs sm:text-sm text-text-main/60">
            {savedProducts.length} {savedProducts.length === 1 ? 'item' : 'items'} saved in your
            wishlist.
          </p>
        </div>
        <Link
          to="/shop"
          className="btn-secondary inline-flex items-center justify-center gap-2 text-xs sm:text-sm py-2.5 px-5 self-start sm:self-auto"
        >
          Browse More Gifts <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6 md:gap-8">
          {[0, 1, 2, 3].map((idx) => (
            <ProductSkeletonCard key={idx} />
          ))}
        </div>
      ) : fetchError ? (
        <div className="bg-red-50 border border-red-200 rounded-2xl sm:rounded-[32px] p-8 sm:p-16 text-center space-y-5 max-w-xl mx-auto">
          <AlertCircle className="w-12 h-12 text-red-600 mx-auto" />
          <div className="space-y-2">
            <h2 className="text-xl sm:text-2xl font-serif font-bold text-burgundy">
              Unable to load saved gifts
            </h2>
            <p className="text-xs sm:text-sm text-red-700 leading-relaxed">{fetchError}</p>
          </div>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="btn-primary inline-flex items-center gap-2 text-sm"
          >
            <RefreshCw className="w-4 h-4" />
            Try Again
          </button>
        </div>
      ) : savedProducts.length === 0 ? (
        <div className="bg-white border border-gold-light rounded-2xl sm:rounded-[32px] p-8 sm:p-16 text-center space-y-5 max-w-xl mx-auto">
          <div className="w-16 h-16 sm:w-20 sm:h-20 bg-cream rounded-full flex items-center justify-center mx-auto border border-gold-light">
            <Heart className="w-7 h-7 sm:w-9 sm:h-9 text-burgundy/40" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl sm:text-2xl font-serif font-bold text-burgundy">
              No saved gifts yet
            </h2>
            <p className="text-xs sm:text-sm text-text-main/60 leading-relaxed">
              Tap the heart icon on any product to keep track of gifts you want to revisit or share
              later.
            </p>
          </div>
          <Link to="/shop" className="btn-primary inline-flex items-center gap-2 text-sm">
            Explore Collection <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6 md:gap-8">
          {savedProducts.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}
    </div>
  );
};
