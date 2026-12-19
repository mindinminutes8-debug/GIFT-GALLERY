import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Minus, Plus, ShieldCheck, ShoppingBag, Trash2 } from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { formatINR } from '../utils/formatters';

export const CartPage: React.FC = () => {
  const { items, removeFromCart, updateQuantity, subtotal } = useCart();

  if (items.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 sm:py-28 text-center space-y-6">
        <div className="w-20 h-20 rounded-full bg-cream-dark border border-gold-light flex items-center justify-center mx-auto">
          <ShoppingBag className="w-9 h-9 text-burgundy/50" />
        </div>
        <div className="space-y-2">
          <h1 className="text-3xl sm:text-4xl font-serif font-black text-burgundy">
            Your Shopping Bag is Empty
          </h1>
          <p className="text-sm text-text-main/60 max-w-md mx-auto">
            Browse our handcrafted gifts, home decor, and personalized hampers to start curated
            gifting.
          </p>
        </div>
        <Link to="/shop" className="btn-primary inline-flex px-8 py-3.5 text-sm">
          Explore Gifts
          <ArrowRight className="w-4 h-4 ml-1" />
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-8 sm:py-12 md:py-16">
      <div className="mb-8 border-b border-gold-light pb-6">
        <span className="text-[11px] font-black uppercase tracking-[0.25em] text-gold">
          Review Bag
        </span>
        <h1 className="text-3xl sm:text-4xl font-serif font-black text-burgundy uppercase mt-1">
          Shopping Bag ({items.reduce((s, i) => s + i.quantity, 0)})
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        <div className="lg:col-span-8 space-y-4">
          {/* Items */}
          <div className="space-y-4">
            {items.map((item) => (
              <div
                key={item.id}
                className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light p-4 sm:p-6 flex gap-4 sm:gap-6 items-start shadow-xs"
              >
                <Link
                  to={`/product/${item.id}`}
                  className="w-24 h-28 sm:w-28 sm:h-36 rounded-xl sm:rounded-2xl overflow-hidden bg-cream-dark border border-gold-light shrink-0"
                >
                  <img
                    src={item.image}
                    alt={item.name}
                    className="w-full h-full object-cover hover:scale-105 transition-transform"
                  />
                </Link>

                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-widest text-gold">
                        {item.category}
                      </span>
                      <Link
                        to={`/product/${item.id}`}
                        className="block font-serif font-bold text-base sm:text-lg text-burgundy hover:text-gold transition-colors line-clamp-1"
                      >
                        {item.name}
                      </Link>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFromCart(item.id)}
                      aria-label={`Remove ${item.name}`}
                      className="p-2 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {item.giftMessage && (
                    <p className="text-xs italic text-stone-600 bg-cream-dark px-3 py-1.5 rounded-lg border border-gold-light/40">
                      &ldquo;{item.giftMessage}&rdquo;
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                    <div className="flex items-center bg-cream-dark rounded-xl border border-gold-light p-1">
                      <button
                        type="button"
                        onClick={() => updateQuantity(item.id, item.quantity - 1)}
                        aria-label="Decrease quantity"
                        className="w-8 h-8 flex items-center justify-center hover:bg-white rounded-lg text-burgundy"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-9 text-center font-mono font-bold text-sm text-burgundy">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQuantity(item.id, item.quantity + 1)}
                        aria-label="Increase quantity"
                        className="w-8 h-8 flex items-center justify-center hover:bg-white rounded-lg text-burgundy"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="text-right">
                      <p className="font-mono font-black text-lg text-burgundy tabular-nums">
                        {formatINR(item.price * item.quantity)}
                      </p>
                      <p className="text-[11px] font-mono text-stone-500">
                        {formatINR(item.price)} each
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Summary */}
        <div className="lg:col-span-4 lg:sticky lg:top-48 space-y-6">
          <div className="bg-white rounded-3xl border border-gold-light p-6 sm:p-8 shadow-xl shadow-burgundy/5 space-y-6">
            <h2 className="text-lg font-serif font-bold text-burgundy uppercase tracking-wider border-b border-gold-light pb-4">
              Order Summary
            </h2>

            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="font-bold text-text-main/70">Subtotal</span>
                <span className="font-sans font-bold text-burgundy tabular-nums">
                  {formatINR(subtotal)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-bold text-text-main/70">Delivery</span>
                <span className="font-sans font-bold text-emerald-700 tabular-nums">
                  FREE (₹0)
                </span>
              </div>
              <div className="flex justify-between pt-3 border-t border-gold-light text-lg font-serif font-black text-burgundy">
                <span>Total</span>
                <span className="font-sans font-black text-xl tabular-nums">
                  {formatINR(subtotal)}
                </span>
              </div>
            </div>

            <Link to="/checkout" className="btn-primary w-full h-14 text-base">
              Proceed to Checkout
              <ArrowRight className="w-5 h-5" />
            </Link>

            <div className="flex items-center justify-center gap-2 text-xs text-stone-500 text-center leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-gold shrink-0" />
              <span>
                Pay the exact order amount by UPI, then enter the UTR (transaction reference number)
                to complete your order. Delivery is free.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
