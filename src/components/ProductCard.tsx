import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Eye, Heart, ShoppingBag, Star } from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { useNavigation } from '../contexts/NavigationContext';
import { useToast } from '../contexts/ToastContext';
import { useWishlist } from '../contexts/WishlistContext';
import { Product } from '../types/store';
import { formatINR, getDiscountPercent, getProductImages } from '../utils/formatters';
import { QuickViewModal } from './QuickViewModal';

export const ProductCard: React.FC<{ product: Product }> = ({ product }) => {
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const { addToCart } = useCart();
  const { toggleWishlist, isInWishlist } = useWishlist();
  const { showToast } = useToast();
  const { openCart } = useNavigation();

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (product.stock <= 0) {
      showToast('This product is currently out of stock', 'error');
      return;
    }
    addToCart(product, 1);
    showToast(`${product.name} added to bag!`);
    openCart();
  };

  const handleQuickView = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setQuickViewOpen(true);
  };

  const handleWishlist = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleWishlist(product.id);
    showToast(isInWishlist(product.id) ? 'Removed from wishlist' : 'Added to wishlist');
  };

  const primaryImg = getProductImages(product)[0] || product.image;
  const discountPct = getDiscountPercent(product.price, product.oldPrice);
  const hasDiscount = !!(product.oldPrice && product.oldPrice > product.price && discountPct > 0);
  const wishlisted = isInWishlist(product.id);

  return (
    <>
      <motion.div
        whileHover={{ y: -8 }}
        className="group relative bg-white border border-gold-light rounded-2xl sm:rounded-[32px] overflow-hidden hover:shadow-2xl hover:shadow-burgundy/5 transition-all duration-500 flex flex-col"
      >
        <Link to={`/product/${product.id}`} className="flex-1 flex flex-col">
          <div className="relative aspect-[4/5] overflow-hidden bg-cream-dark">
            <img
              src={primaryImg}
              alt={product.name}
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
              loading="lazy"
              referrerPolicy="no-referrer"
            />

            <button
              type="button"
              onClick={handleWishlist}
              aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
              className={`sm:hidden absolute top-2 right-2 w-9 h-9 rounded-full shadow-md backdrop-blur-md flex items-center justify-center transition-all z-10 ${
                wishlisted ? 'bg-burgundy text-white' : 'bg-white/90 text-burgundy'
              }`}
            >
              <Heart className={`w-4 h-4 ${wishlisted ? 'fill-current' : ''}`} />
            </button>

            <div className="hidden sm:flex absolute top-4 right-4 flex-col gap-2 translate-x-12 opacity-0 group-hover:translate-x-0 group-hover:opacity-100 transition-all duration-300 z-10">
              <button
                type="button"
                onClick={handleWishlist}
                aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
                className={`p-3 rounded-full shadow-lg backdrop-blur-md transition-all ${
                  wishlisted
                    ? 'bg-burgundy text-white'
                    : 'bg-white/90 text-burgundy hover:bg-white'
                }`}
              >
                <Heart className={`w-5 h-5 ${wishlisted ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleQuickView}
                aria-label="Quick view"
                title="Quick View"
                className="p-3 rounded-full shadow-lg backdrop-blur-md bg-white/90 text-burgundy hover:bg-gold hover:text-burgundy transition-all"
              >
                <Eye className="w-5 h-5" />
              </button>
            </div>

            <div className="absolute top-2 left-2 sm:top-4 sm:left-4 flex flex-col gap-1 sm:gap-2 z-10">
              {hasDiscount && (
                <span className="bg-gold text-burgundy px-2 py-0.5 sm:px-3 sm:py-1 rounded-full text-[9px] sm:text-[10px] font-black uppercase tracking-wider sm:tracking-widest shadow-md">
                  {discountPct}% Off
                </span>
              )}
              {product.isBestseller && (
                <span className="bg-burgundy text-white px-2 py-0.5 sm:px-3 sm:py-1 rounded-full text-[9px] sm:text-[10px] font-black uppercase tracking-wider sm:tracking-widest shadow-md">
                  Bestseller
                </span>
              )}
            </div>

            <div className="sm:hidden absolute bottom-2 right-2 flex items-center gap-1.5 z-10">
              <button
                type="button"
                onClick={handleQuickView}
                aria-label="Quick view"
                className="h-8 px-2.5 bg-white/95 backdrop-blur-md text-burgundy text-[10px] font-bold rounded-lg shadow-md border border-gold-light/60 flex items-center gap-1 active:scale-95"
              >
                <Eye className="w-3 h-3 text-gold" />
                <span>Quick View</span>
              </button>
              {product.stock > 0 && (
                <button
                  type="button"
                  onClick={handleQuickAdd}
                  aria-label="Quick Add to Bag"
                  className="w-8 h-8 bg-burgundy text-white rounded-lg shadow-md flex items-center justify-center active:scale-95"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="hidden sm:flex absolute bottom-4 inset-x-4 translate-y-12 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all duration-300 items-center gap-2 z-10">
              <button
                type="button"
                onClick={handleQuickView}
                className="flex-1 h-11 bg-white/95 backdrop-blur-sm text-burgundy border border-gold-light/80 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-xl hover:bg-gold hover:text-burgundy hover:border-gold transition-all active:scale-95"
              >
                <Eye className="w-4 h-4" />
                Quick View
              </button>
              {product.stock > 0 && (
                <button
                  type="button"
                  onClick={handleQuickAdd}
                  aria-label="Quick Add to Bag"
                  title="Quick Add to Bag"
                  className="h-11 px-4 bg-burgundy text-white rounded-2xl font-bold text-xs flex items-center justify-center shadow-xl hover:bg-burgundy-light transition-all active:scale-95"
                >
                  <ShoppingBag className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="p-3 sm:p-5 lg:p-6 space-y-2 sm:space-y-3.5 flex-1 flex flex-col justify-between">
            <div className="space-y-0.5 sm:space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] sm:text-xs text-text-main/60 font-bold uppercase tracking-wider sm:tracking-widest truncate">
                <span className="truncate">{product.category}</span>
                {product.subcategorySlug && (
                  <>
                    <span className="text-gold hidden sm:inline">·</span>
                    <span className="hidden sm:inline truncate">{product.subcategorySlug}</span>
                  </>
                )}
              </div>
              <h3 className="text-sm sm:text-base lg:text-lg font-serif font-bold text-burgundy line-clamp-1 group-hover:text-gold transition-colors">
                {product.name}
              </h3>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-1.5 sm:gap-4">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-baseline gap-1.5">
                  <span className="text-base sm:text-xl font-mono font-bold text-burgundy tabular-nums">
                    {formatINR(product.price)}
                  </span>
                  {hasDiscount && product.oldPrice && (
                    <span className="text-[11px] sm:text-sm font-mono text-text-main/40 line-through tabular-nums">
                      {formatINR(product.oldPrice)}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-0.5 sm:gap-1">
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <Star
                      key={idx}
                      className={`w-2.5 h-2.5 sm:w-3 sm:h-3 ${
                        idx < Math.floor(product.rating)
                          ? 'text-gold fill-current'
                          : 'text-gold-light'
                      }`}
                    />
                  ))}
                  <span className="text-[10px] font-bold text-text-main/40 ml-1">
                    ({product.reviewCount || 0})
                  </span>
                </div>
              </div>

              {product.stock < 5 && product.stock > 0 && (
                <span className="text-[9px] sm:text-[10px] font-bold text-red-500 uppercase tracking-tighter">
                  Only {product.stock} left
                </span>
              )}
              {product.stock === 0 && (
                <span className="text-[9px] sm:text-[10px] font-bold text-text-main/40 uppercase tracking-tighter">
                  Out of Stock
                </span>
              )}
            </div>
          </div>
        </Link>
      </motion.div>

      <QuickViewModal
        product={product}
        isOpen={quickViewOpen}
        onClose={() => setQuickViewOpen(false)}
      />
    </>
  );
};

export const ProductSkeletonCard: React.FC = () => (
  <div className="card-premium shimmer">
    <div className="aspect-[4/5] bg-gold-light/40" />
    <div className="p-3 sm:p-5 lg:p-6 space-y-3 sm:space-y-4">
      <div className="space-y-1.5">
        <div className="h-2.5 w-1/3 bg-gold-light rounded" />
        <div className="h-4 sm:h-5 w-3/4 bg-gold-light rounded" />
      </div>
      <div className="flex justify-between items-end">
        <div className="h-6 sm:h-8 w-1/2 bg-gold-light rounded" />
        <div className="h-3 sm:h-4 w-1/4 bg-gold-light rounded" />
      </div>
    </div>
  </div>
);
