import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Heart,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Square,
  Star,
  Volume2,
} from 'lucide-react';
import { ProductCard } from '../components/ProductCard';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useToast } from '../contexts/ToastContext';
import { useWishlist } from '../contexts/WishlistContext';
import { STORE_INFO } from '../data/storeConfig';
import { stopSpeaking, synthesizeAndPlaySpeech } from '../lib/tts';
import { fetchProductByIdFromSupabase, subscribeActiveProducts } from '../services/productService';
import { DEFAULT_SEO_SETTINGS } from '../services/seoService';
import { useShippingConfig } from '../services/shippingService';
import { Product } from '../types/store';
import { formatINR, getDiscountPercent, getProductImages } from '../utils/formatters';
import {
  cleanPincode,
  isValidIndianPincode,
  resolveShippingQuote,
} from '../utils/shipping';

export const ProductDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { isAdmin } = useAuth();
  const { addToCart } = useCart();
  const { toggleWishlist, isInWishlist } = useWishlist();
  const { showToast } = useToast();

  const [product, setProduct] = useState<Product | null>(null);
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [related, setRelated] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const { settings: shippingSettings, pincode: savedPincode, updatePincode } = useShippingConfig();
  const [quantity, setQuantity] = useState(1);
  const [pincode, setPincode] = useState(savedPincode);
  const [pincodeStatus, setPincodeStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>(
    savedPincode ? 'valid' : 'idle'
  );
  const [activeTab, setActiveTab] = useState<'description' | 'specs' | 'reviews'>('description');
  const [ttsState, setTtsState] = useState<'idle' | 'loading' | 'playing'>('idle');

  useEffect(() => {
    stopSpeaking();
    setTtsState('idle');
    if (!id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setFetchError(null);
    setSelectedImageIdx(0);
    setQuantity(1);

    let cancelled = false;
    let unsubRelated: (() => void) | undefined;

    fetchProductByIdFromSupabase(id, isAdmin)
      .then((mapped) => {
        if (cancelled) return;
        if (!mapped || (mapped.status === 'inactive' && !isAdmin)) {
          setProduct(null);
          setLoading(false);
          return;
        }
        setProduct(mapped);
        setLoading(false);

        unsubRelated = subscribeActiveProducts((all) => {
          if (cancelled) return;
          setRelated(
            all
              .filter((p) => p.id !== mapped.id && p.categorySlug === mapped.categorySlug)
              .slice(0, 4)
          );
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setProduct(null);
        setFetchError(
          err instanceof Error ? err.message : 'Unable to load product details from Supabase.'
        );
        setLoading(false);
      });

    return () => {
      cancelled = true;
      stopSpeaking();
      if (unsubRelated) unsubRelated();
    };
  }, [id, isAdmin, reloadKey]);

  useEffect(() => {
    const scriptId = 'product-jsonld';
    const existing = document.head.querySelector<HTMLScriptElement>(`script#${scriptId}`);
    if (!product) {
      if (existing) existing.remove();
      return;
    }

    const baseUrl = DEFAULT_SEO_SETTINGS.canonicalBaseUrl.replace(/\/+$/, '');
    const productUrl = `${baseUrl}/product/${encodeURIComponent(product.id)}`;
    const resolvedImages = getProductImages(product).map((imgUrl) =>
      imgUrl.startsWith('/') ? `${baseUrl}${imgUrl}` : imgUrl
    );

    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.name,
      description: product.description || product.name,
      url: productUrl,
      image: resolvedImages,
      brand: {
        '@type': 'Brand',
        name: STORE_INFO.storeName,
      },
      offers: {
        '@type': 'Offer',
        url: productUrl,
        priceCurrency: 'INR',
        price: Number(product.price).toFixed(2),
        availability:
          product.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        itemCondition: 'https://schema.org/NewCondition',
      },
    };

    if (product.sku) jsonLd.sku = product.sku;
    if (product.category) jsonLd.category = product.category;
    if (product.reviewCount > 0 && product.rating > 0) {
      jsonLd.aggregateRating = {
        '@type': 'AggregateRating',
        ratingValue: Number(product.rating).toFixed(1),
        reviewCount: product.reviewCount,
      };
    }

    const script = existing || document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(jsonLd);
    if (!existing) {
      document.head.appendChild(script);
    }

    return () => {
      const tag = document.head.querySelector<HTMLScriptElement>(`script#${scriptId}`);
      if (tag) tag.remove();
    };
  }, [product]);

  const handleAddToCart = () => {
    if (!product || product.stock <= 0) return;
    addToCart(product, quantity);
    showToast(`${product.name} added to bag!`);
  };

  const handleCheckPincode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cleanPincode(pincode);
    if (!isValidIndianPincode(cleaned)) {
      setPincodeStatus('invalid');
      return;
    }
    setPincode(cleaned);
    updatePincode(cleaned);
    setPincodeStatus('valid');
  };

  const handleToggleTts = async () => {
    if (!product) return;
    if (ttsState === 'playing') {
      stopSpeaking();
      setTtsState('idle');
      return;
    }
    setTtsState('loading');
    try {
      const narration = `${product.name}, curated in ${product.category} for ${formatINR(product.price)}. ${product.description}`;
      const { audio } = await synthesizeAndPlaySpeech({
        text: narration,
        voiceName: 'Kore',
        style: 'Warm luxury boutique curator describing a handcrafted gift',
      });
      setTtsState('playing');
      audio.onended = () => setTtsState('idle');
    } catch (err: any) {
      setTtsState('idle');
      showToast(err?.message || 'Voice preview unavailable right now', 'error');
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-20 animate-pulse">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-20">
          <div className="aspect-[4/5] bg-cream-dark rounded-[40px]" />
          <div className="space-y-8">
            <div className="h-4 w-1/4 bg-cream-dark rounded" />
            <div className="h-12 w-3/4 bg-cream-dark rounded" />
            <div className="h-20 w-full bg-cream-dark rounded" />
            <div className="h-10 w-1/2 bg-cream-dark rounded" />
          </div>
        </div>
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center text-center space-y-5 px-4">
        <AlertCircle className="w-12 h-12 text-red-600" />
        <h2 className="text-3xl font-serif font-bold text-burgundy">Unable to load gift</h2>
        <p className="text-sm text-red-700 max-w-md">{fetchError}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="btn-primary inline-flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            Try Again
          </button>
          <Link to="/shop" className="btn-secondary">
            Return to Gallery
          </Link>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center text-center space-y-6 px-4">
        <h2 className="text-4xl font-serif font-bold text-burgundy">Gift not found</h2>
        <p className="text-text-main/60">
          The treasure you're looking for might have been moved or is currently unavailable.
        </p>
        <Link to="/shop" className="btn-primary">
          Return to Gallery
        </Link>
      </div>
    );
  }

  const images = getProductImages(product);
  const activeImage = images[selectedImageIdx] || product.image;
  const discountPct = getDiscountPercent(product.price, product.oldPrice);
  const maxQty = Math.max(1, product.stock);
  const wishlisted = isInWishlist(product.id);

  return (
    <div className="pb-24 lg:pb-16">
      {isAdmin && product.status === 'inactive' && (
        <div className="bg-amber-100 border-b border-amber-300 px-4 py-2.5 text-center text-xs font-bold text-amber-900">
          Admin Preview: This product is currently Inactive and hidden from customers.{' '}
          <Link to="/admin" className="underline font-black">
            Manage in Admin Dashboard
          </Link>
        </div>
      )}

      {/* Breadcrumbs */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        <nav className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-text-main/40 overflow-x-auto no-scrollbar whitespace-nowrap">
          <Link to="/" className="hover:text-burgundy">
            Home
          </Link>
          <ChevronRight className="w-3 h-3 flex-shrink-0" />
          <Link to={`/category/${product.categorySlug}`} className="hover:text-burgundy">
            {product.category}
          </Link>
          <ChevronRight className="w-3 h-3 flex-shrink-0" />
          <span className="text-gold truncate max-w-[180px] sm:max-w-[200px]">{product.name}</span>
        </nav>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 sm:gap-10 lg:gap-12 xl:gap-14">
          {/* Gallery */}
          <div className="lg:col-span-7 space-y-3 sm:space-y-6 lg:sticky lg:top-48 lg:self-start">
            <div className="relative aspect-square sm:aspect-[4/5] rounded-2xl sm:rounded-[40px] overflow-hidden bg-cream-dark border border-gold-light group cursor-zoom-in">
              <img
                src={activeImage}
                alt={product.name}
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
              />
              {discountPct > 0 && (
                <span className="absolute top-3 left-3 sm:top-6 sm:left-6 bg-gold text-burgundy px-3 py-1 rounded-full text-xs font-black uppercase tracking-widest shadow-md">
                  {discountPct}% Off
                </span>
              )}
              <div className="absolute top-3 right-3 sm:top-6 sm:right-6">
                <button
                  type="button"
                  aria-label="Share product"
                  onClick={() => {
                    if (navigator.share) {
                      navigator.share({ title: product.name, url: window.location.href }).catch(() => {});
                    } else {
                      navigator.clipboard?.writeText(window.location.href);
                      showToast('Product link copied!');
                    }
                  }}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-white/85 backdrop-blur-md rounded-full text-burgundy shadow-xl hover:bg-white transition-all"
                >
                  <Share2 className="w-5 h-5" />
                </button>
              </div>
            </div>

            {images.length > 1 && (
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-2.5 sm:gap-4">
                {images.map((imgUrl, idx) => (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    className={`aspect-square rounded-xl sm:rounded-2xl overflow-hidden border-2 bg-cream-dark cursor-pointer transition-all ${
                      idx === selectedImageIdx
                        ? 'border-burgundy ring-2 ring-gold/40'
                        : 'border-gold-light opacity-65 hover:opacity-100 hover:border-burgundy/60'
                    }`}
                  >
                    <img
                      src={imgUrl}
                      alt={`${product.name} view ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Info Column */}
          <div className="lg:col-span-5 space-y-6 sm:space-y-10">
            <div className="space-y-3 sm:space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] sm:text-xs font-black uppercase tracking-[0.22em] sm:tracking-[0.3em] text-gold truncate">
                    {product.category}
                  </span>
                  {product.sku && (
                    <span className="font-mono text-[10px] font-bold text-stone-600 bg-cream-dark px-2 py-0.5 rounded-md border border-gold-light shrink-0">
                      SKU: {product.sku}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 text-gold shrink-0">
                  <Star className="w-4 h-4 fill-current" />
                  <span className="text-sm font-bold">{product.rating}</span>
                  <span className="text-xs text-text-main/40 ml-1">
                    ({product.reviewCount} Reviews)
                  </span>
                </div>
              </div>

              <h1 className="text-2xl sm:text-4xl md:text-5xl font-serif font-black text-burgundy uppercase leading-tight">
                {product.name}
              </h1>

              <p className="text-sm sm:text-lg text-text-main/70 leading-relaxed">
                {product.description}
              </p>

              <button
                type="button"
                onClick={handleToggleTts}
                disabled={ttsState === 'loading'}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-cream-dark hover:bg-gold/15 border border-gold-light text-xs font-bold text-burgundy transition-all"
              >
                {ttsState === 'loading' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" />
                ) : ttsState === 'playing' ? (
                  <Square className="w-3.5 h-3.5 text-burgundy fill-current" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-gold" />
                )}
                <span>
                  {ttsState === 'loading'
                    ? 'Synthesizing Voice...'
                    : ttsState === 'playing'
                      ? 'Stop Audio Story'
                      : 'Listen to Gift Story'}
                </span>
              </button>
            </div>

            {/* Price */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline gap-3 sm:gap-4">
                <span className="text-3xl sm:text-4xl font-mono font-black text-burgundy tabular-nums">
                  {formatINR(product.price)}
                </span>
                {product.oldPrice && product.oldPrice > product.price && (
                  <span className="text-lg sm:text-xl font-mono font-bold text-text-main/30 line-through tabular-nums">
                    {formatINR(product.oldPrice)}
                  </span>
                )}
                {discountPct > 0 && (
                  <span className="bg-gold/10 text-gold px-3 py-1 rounded-full text-xs font-black uppercase tracking-widest">
                    {discountPct}% Off
                  </span>
                )}
              </div>
              <p className="text-[10px] font-black uppercase tracking-widest text-text-main/40 italic">
                Tax inclusive. Free premium wrapping included.
              </p>
            </div>

            {/* Add to bag & Wishlist */}
            <div className="space-y-4 sm:space-y-6 pt-4 sm:pt-6 border-t border-gold-light">
              <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-4">
                <div className="flex items-center bg-cream-dark rounded-2xl border border-gold-light p-1 h-12 sm:h-14 shrink-0">
                  <button
                    type="button"
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    disabled={quantity <= 1 || product.stock === 0}
                    aria-label="Decrease quantity"
                    className="w-10 h-10 flex items-center justify-center hover:bg-white rounded-xl transition-colors disabled:opacity-40"
                  >
                    <Minus className="w-4 h-4 text-burgundy" />
                  </button>
                  <span className="w-10 text-center text-base sm:text-lg font-mono font-black text-burgundy tabular-nums">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity(Math.min(maxQty, quantity + 1))}
                    disabled={quantity >= maxQty || product.stock === 0}
                    aria-label="Increase quantity"
                    className="w-10 h-10 flex items-center justify-center hover:bg-white rounded-xl transition-colors disabled:opacity-40"
                  >
                    <Plus className="w-4 h-4 text-burgundy" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAddToCart}
                  disabled={product.stock === 0}
                  className="btn-primary order-last sm:order-none w-full sm:w-auto sm:flex-1 h-12 sm:h-14 text-base sm:text-lg"
                >
                  <ShoppingBag className="w-5 h-5" />
                  {product.stock === 0 ? 'Out of Stock' : 'Add to Bag'}
                </button>

                <button
                  type="button"
                  onClick={() => toggleWishlist(product.id)}
                  aria-label="Toggle wishlist"
                  className={`h-12 w-12 sm:h-14 sm:w-14 rounded-2xl flex items-center justify-center border transition-all shrink-0 ${
                    wishlisted
                      ? 'bg-burgundy text-white border-burgundy'
                      : 'bg-white text-burgundy border-gold-light hover:bg-cream-dark'
                  }`}
                >
                  <Heart className={`w-5 h-5 sm:w-6 sm:h-6 ${wishlisted ? 'fill-current' : ''}`} />
                </button>
              </div>

              <a
                href={`https://wa.me/${STORE_INFO.phone.raw}?text=${encodeURIComponent(
                  `Hi Gift Gallery, I would like to ask about "${product.name}" (Price: ₹${product.price})`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-12 rounded-2xl bg-[#25D366]/10 hover:bg-[#25D366] text-stone-800 hover:text-white border border-[#25D366]/40 hover:border-[#25D366] transition-all duration-300 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs active:scale-95 group"
              >
                <MessageCircle className="w-4 h-4 text-[#25D366] group-hover:text-white transition-colors" />
                <span>Ask about this gift on WhatsApp</span>
              </a>

              {product.stock > 0 && product.stock < 10 && (
                <p className="text-xs font-black uppercase tracking-widest text-red-600">
                  Only {product.stock} pieces remaining in stock
                </p>
              )}
            </div>

            {/* Pincode Checker */}
            <div className="bg-cream-dark rounded-2xl sm:rounded-3xl p-4 sm:p-6 space-y-3 sm:space-y-4 border border-gold-light">
              <h4 className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-burgundy">
                <MapPin className="w-4 h-4" /> Check Delivery
              </h4>
              <form onSubmit={handleCheckPincode} className="flex gap-2">
                <input
                  placeholder="Enter Pincode (e.g. 400059)"
                  maxLength={6}
                  inputMode="numeric"
                  className="flex-1 min-h-[44px] bg-white border border-gold-light rounded-xl px-4 text-base sm:text-sm font-mono outline-none focus:ring-2 focus:ring-burgundy"
                  value={pincode}
                  onChange={(e) => {
                    setPincodeStatus('idle');
                    setPincode(cleanPincode(e.target.value));
                  }}
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-5 sm:px-6 py-3 bg-burgundy text-white font-bold rounded-xl text-xs uppercase tracking-widest transition-all active:scale-95"
                >
                  Check
                </button>
              </form>
              <AnimatePresence>
                {pincodeStatus === 'valid' &&
                  (() => {
                    const prodQuote = resolveShippingQuote(
                      product.price * quantity,
                      shippingSettings,
                      pincode
                    );
                    return (
                      <motion.div
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex flex-wrap items-center gap-1.5 text-green-700 text-xs font-bold"
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {prodQuote.zoneLabel} • Estimated Delivery: {prodQuote.timeline}
                        </span>
                      </motion.div>
                    );
                  })()}
                {pincodeStatus === 'invalid' && (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-center gap-2 text-red-600 text-xs font-bold"
                  >
                    Enter a valid 6-digit Indian pincode.
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Trust Badges */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
              {[
                { icon: ShieldCheck, title: 'Secure Checkout' },
                { icon: Package, title: 'Artisanal Packing' },
                { icon: Sparkles, title: 'Genuine Quality' },
              ].map((badge, idx) => (
                <div
                  key={idx}
                  className="flex flex-col items-center gap-1.5 sm:gap-2 text-center p-3 sm:p-4 bg-white border border-gold-light rounded-2xl"
                >
                  <badge.icon className="w-5 h-5 text-gold" />
                  <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-tight text-text-main/60">
                    {badge.title}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Details Tabs */}
        <div className="mt-14 sm:mt-24 lg:mt-32">
          <div className="flex border-b border-gold-light gap-6 sm:gap-12 mb-6 sm:mb-12 overflow-x-auto no-scrollbar">
            {[
              { id: 'description' as const, label: 'Detailed Description' },
              { id: 'specs' as const, label: 'Specifications' },
              { id: 'reviews' as const, label: 'Reviews & Stories' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`pb-3 sm:pb-4 min-h-[44px] text-[11px] sm:text-xs font-black uppercase tracking-[0.2em] sm:tracking-[0.3em] transition-all relative whitespace-nowrap ${
                  activeTab === tab.id ? 'text-burgundy' : 'text-text-main/30 hover:text-burgundy'
                }`}
              >
                {tab.label}
                {activeTab === tab.id && (
                  <motion.div
                    layoutId="tab-underline"
                    className="absolute bottom-0 inset-x-0 h-1 bg-burgundy rounded-full"
                  />
                )}
              </button>
            ))}
          </div>

          <div className="max-w-4xl">
            {activeTab === 'description' && (
              <div className="prose prose-burgundy max-w-none text-text-main/70 leading-relaxed text-sm sm:text-lg">
                <p>{product.description}</p>
                <p className="mt-4 sm:mt-6">
                  Each piece in our collection is curated with the utmost care, ensuring that it
                  meets our strict standards for craftsmanship, ethical production, and aesthetic
                  excellence. When you choose a gift from the Gallery, you're not just giving an
                  item; you're sharing a story of quality and refined taste.
                </p>
              </div>
            )}

            {activeTab === 'specs' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-16 gap-y-2 sm:gap-y-6">
                {product.specifications ? (
                  Object.entries(product.specifications).map(([k, v]) => (
                    <div
                      key={k}
                      className="flex justify-between py-3.5 sm:py-4 border-b border-gold-light/40"
                    >
                      <span className="text-xs font-black uppercase tracking-widest text-text-main/40">
                        {k}
                      </span>
                      <span className="text-sm font-bold text-burgundy">{v}</span>
                    </div>
                  ))
                ) : (
                  <>
                    <div className="flex justify-between py-3.5 sm:py-4 border-b border-gold-light/40">
                      <span className="text-xs font-black uppercase tracking-widest text-text-main/40">
                        Material
                      </span>
                      <span className="text-sm font-bold text-burgundy">Premium Composite</span>
                    </div>
                    <div className="flex justify-between py-3.5 sm:py-4 border-b border-gold-light/40">
                      <span className="text-xs font-black uppercase tracking-widest text-text-main/40">
                        Origin
                      </span>
                      <span className="text-sm font-bold text-burgundy">Handcrafted in India</span>
                    </div>
                    <div className="flex justify-between py-3.5 sm:py-4 border-b border-gold-light/40">
                      <span className="text-xs font-black uppercase tracking-widest text-text-main/40">
                        Dimensions
                      </span>
                      <span className="text-sm font-bold text-burgundy">Standard 12x12x8 cm</span>
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'reviews' && (
              <div className="space-y-8 sm:space-y-12">
                <div className="flex items-center gap-6 sm:gap-8">
                  <div className="text-center">
                    <span className="text-4xl sm:text-6xl font-serif font-black text-burgundy leading-none">
                      {product.rating}
                    </span>
                    <p className="text-[10px] font-black uppercase tracking-widest text-text-main/40 mt-2">
                      Average Rating
                    </p>
                  </div>
                  <div className="flex-1 space-y-2">
                    {[5, 4, 3, 2, 1].map((ratingRow) => (
                      <div key={ratingRow} className="flex items-center gap-3 sm:gap-4">
                        <span className="text-[10px] font-bold w-4">{ratingRow}</span>
                        <div className="flex-1 h-1.5 bg-cream-dark rounded-full overflow-hidden border border-gold-light/20">
                          <div
                            className={`h-full bg-gold ${
                              ratingRow === 5 ? 'w-4/5' : ratingRow === 4 ? 'w-1/5' : 'w-[2%]'
                            }`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="space-y-4 pt-4 sm:pt-10">
                  <p className="text-sm italic text-text-main/40">
                    No reviews yet. Be the first to share your gifting story!
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Related Products */}
        {related.length > 0 && (
          <section className="mt-16 sm:mt-28 space-y-6 sm:space-y-10">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-2xl sm:text-4xl font-serif font-black text-burgundy uppercase tracking-tight">
                  You May Also Adore
                </h2>
                <p className="text-xs sm:text-base text-text-main/60">
                  Selected treasures matching your refined taste.
                </p>
              </div>
              <Link
                to="/shop"
                className="text-xs font-black uppercase tracking-widest text-gold hover:text-burgundy transition-all pb-1 border-b border-gold-light self-start md:self-auto"
              >
                View Full Gallery
              </Link>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
              {related.map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Mobile Sticky Bottom Add-to-Bag Bar */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-xl border-t border-gold-light px-4 py-3 flex gap-4 items-center shadow-[0_-6px_24px_rgba(74,14,14,0.08)]">
        <div className="flex flex-col">
          <span className="text-[10px] font-black uppercase tracking-tighter text-text-main/40 leading-none">
            Price
          </span>
          <span className="text-lg sm:text-xl font-mono font-black text-burgundy leading-tight tabular-nums">
            {formatINR(product.price)}
          </span>
        </div>
        <button
          type="button"
          onClick={handleAddToCart}
          disabled={product.stock === 0}
          className="btn-primary flex-1 h-12"
        >
          <ShoppingBag className="w-5 h-5" />
          {product.stock === 0 ? 'Out of Stock' : 'Add to Bag'}
        </button>
      </div>
    </div>
  );
};
