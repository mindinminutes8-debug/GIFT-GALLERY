import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Gift,
  Heart,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  X,
} from 'lucide-react';
import { STORE_INFO } from '../data/storeConfig';
import { useCart } from '../contexts/CartContext';
import { useNavigation } from '../contexts/NavigationContext';
import { useToast } from '../contexts/ToastContext';
import { useWishlist } from '../contexts/WishlistContext';
import { Product } from '../types/store';
import { formatINR, getDiscountPercent, getProductImages } from '../utils/formatters';

interface QuickViewModalProps {
  product: Product;
  isOpen: boolean;
  onClose: () => void;
}

export const QuickViewModal: React.FC<QuickViewModalProps> = ({
  product,
  isOpen,
  onClose,
}) => {
  const [qty, setQty] = useState(1);
  const [imgIdx, setImgIdx] = useState(0);
  const [added, setAdded] = useState(false);
  const { addToCart } = useCart();
  const { openCart } = useNavigation();
  const { showToast } = useToast();
  const { toggleWishlist, isInWishlist } = useWishlist();

  const images = getProductImages(product);
  const currentImg = images[imgIdx] || product.image;
  const discountPct = getDiscountPercent(product.price, product.oldPrice);
  const hasDiscount = !!(product.oldPrice && product.oldPrice > product.price && discountPct > 0);
  const wishlisted = isInWishlist(product.id);
  const maxQty = Math.max(1, product.stock);

  const handleAdd = () => {
    if (product.stock <= 0) return;
    addToCart(product, qty);
    setAdded(true);
    showToast(`${product.name} added to bag!`);
    setTimeout(() => {
      setAdded(false);
      onClose();
      openCart();
    }, 650);
  };

  const whatsappUrl = `https://wa.me/${STORE_INFO.phone.raw}?text=${encodeURIComponent(
    `Hi Gift Gallery, I'd like to ask about "${product.name}" (SKU: ${product.sku}, Price: ₹${product.price})`
  )}`;

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[220] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-burgundy/60 backdrop-blur-md"
          />

          <motion.div
            initial={{ opacity: 0, y: 30, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.96 }}
            className="relative z-10 w-full max-w-3xl bg-white rounded-t-3xl sm:rounded-[32px] border border-gold-light shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close quick view"
              className="absolute top-3 right-3 sm:top-4 sm:right-4 z-20 min-w-[40px] min-h-[40px] rounded-full bg-white/90 hover:bg-cream-dark border border-gold-light text-burgundy flex items-center justify-center shadow-sm transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="overflow-y-auto grid grid-cols-1 md:grid-cols-2">
              <div className="p-4 sm:p-6 bg-cream-dark/50 space-y-3">
                <div className="relative aspect-[4/5] rounded-2xl overflow-hidden bg-cream-dark border border-gold-light">
                  <img
                    src={currentImg}
                    alt={product.name}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                  {hasDiscount && (
                    <span className="absolute top-3 left-3 bg-gold text-burgundy px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest shadow-md">
                      {discountPct}% Off
                    </span>
                  )}
                </div>

                {images.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto no-scrollbar">
                    {images.map((url, idx) => (
                      <button
                        key={`${url}-${idx}`}
                        type="button"
                        onClick={() => setImgIdx(idx)}
                        className={`w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 transition-all ${
                          idx === imgIdx
                            ? 'border-burgundy ring-2 ring-gold/40'
                            : 'border-gold-light opacity-60 hover:opacity-100'
                        }`}
                      >
                        <img src={url} alt="" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-5 sm:p-7 flex flex-col justify-between gap-5">
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2 pr-8">
                    <span className="text-[11px] font-black uppercase tracking-widest text-gold truncate">
                      {product.category}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleWishlist(product.id)}
                      aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
                      className={`p-2 rounded-full border transition-all ${
                        wishlisted
                          ? 'bg-burgundy text-white border-burgundy'
                          : 'bg-cream-dark text-burgundy border-gold-light'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${wishlisted ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  <h2 className="text-xl sm:text-2xl font-serif font-black text-burgundy leading-tight">
                    {product.name}
                  </h2>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-0.5 text-gold">
                      {[0, 1, 2, 3, 4].map((i) => (
                        <Star
                          key={i}
                          className={`w-3.5 h-3.5 ${
                            i < Math.floor(product.rating)
                              ? 'fill-current'
                              : 'text-gold-light'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-xs text-stone-500 font-semibold">
                      ({product.reviewCount || 0} reviews)
                    </span>
                    {product.sku && (
                      <span className="ml-auto font-mono text-[10px] font-bold text-stone-500 bg-cream-dark px-2 py-0.5 rounded border border-gold-light">
                        {product.sku}
                      </span>
                    )}
                  </div>

                  <div className="flex items-baseline gap-3">
                    <span className="text-2xl sm:text-3xl font-mono font-black text-burgundy tabular-nums">
                      {formatINR(product.price)}
                    </span>
                    {hasDiscount && product.oldPrice && (
                      <span className="text-sm font-mono text-stone-400 line-through tabular-nums">
                        {formatINR(product.oldPrice)}
                      </span>
                    )}
                  </div>

                  <p className="text-xs sm:text-sm text-stone-600 leading-relaxed line-clamp-4">
                    {product.description}
                  </p>

                  <div className="flex items-center gap-2 text-xs font-semibold text-stone-600 bg-cream-dark px-3 py-2 rounded-xl border border-gold-light/60">
                    <Gift className="w-4 h-4 text-gold shrink-0" />
                    <span>Complimentary gift wrapping &amp; personal note included</span>
                  </div>
                </div>

                <div className="space-y-3 pt-2 border-t border-gold-light/50">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center bg-cream-dark rounded-xl border border-gold-light p-1 h-12 shrink-0">
                      <button
                        type="button"
                        onClick={() => setQty(Math.max(1, qty - 1))}
                        disabled={qty <= 1 || product.stock === 0}
                        className="w-8 h-8 flex items-center justify-center hover:bg-white rounded-lg text-burgundy disabled:opacity-40 transition-all active:scale-95 shadow-xs"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center font-mono font-bold text-sm text-burgundy">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQty(Math.min(maxQty, qty + 1))}
                        disabled={qty >= maxQty || product.stock === 0}
                        className="w-8 h-8 flex items-center justify-center hover:bg-white rounded-lg text-burgundy disabled:opacity-40 transition-all active:scale-95 shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleAdd}
                      disabled={product.stock === 0}
                      className={`flex-1 min-h-[48px] rounded-2xl font-bold flex items-center justify-center gap-2 shadow-lg transition-all active:scale-98 text-sm ${
                        added
                          ? 'bg-emerald-700 text-white'
                          : product.stock === 0
                          ? 'bg-stone-300 text-stone-500 cursor-not-allowed'
                          : 'bg-burgundy text-white hover:bg-burgundy-light'
                      }`}
                    >
                      {added ? (
                        <>
                          <Check className="w-4 h-4" /> Added to Bag
                        </>
                      ) : (
                        <>
                          <ShoppingBag className="w-4 h-4" />
                          {product.stock === 0 ? 'Out of Stock' : 'Add to Bag'}
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-2 pt-0.5">
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[44px] py-2 px-3 rounded-xl border border-emerald-600/40 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-emerald-600 fill-emerald-600/20" />
                      <span>Ask on WhatsApp</span>
                    </a>
                    <Link
                      to={`/product/${product.id}`}
                      onClick={onClose}
                      className="flex-1 min-h-[44px] py-2 px-3 rounded-xl border border-gold-light bg-cream hover:bg-cream-dark text-burgundy text-xs font-bold flex items-center justify-center gap-1.5 transition-all text-center"
                    >
                      <span>Full Details</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
