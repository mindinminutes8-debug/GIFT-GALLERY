import React from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { useNavigation } from '../contexts/NavigationContext';
import { formatINR } from '../utils/formatters';

export const CartDrawer: React.FC = () => {
  const { isCartOpen, closeCart } = useNavigation();
  const { items, updateQuantity, removeFromCart, subtotal } = useCart();

  return (
    <AnimatePresence>
      {isCartOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-burgundy/40 backdrop-blur-sm z-[150]"
            onClick={closeCart}
          />
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed inset-y-0 right-0 w-[92vw] sm:w-full max-w-md bg-white z-[160] shadow-2xl flex flex-col"
          >
            <div className="p-4 sm:p-6 md:p-8 border-b border-gold-light flex items-center justify-between">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <ShoppingBag className="w-5 h-5 sm:w-6 sm:h-6 text-burgundy" />
                <h2 className="text-xl sm:text-2xl font-serif font-black text-burgundy">
                  Your Cart
                </h2>
                <span className="text-xs font-black bg-cream-dark border border-gold-light px-2 py-0.5 rounded-lg text-text-main">
                  {items.length}
                </span>
              </div>
              <button
                onClick={closeCart}
                aria-label="Close cart"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-cream-dark rounded-xl transition-colors"
              >
                <X className="w-5 h-5 sm:w-6 sm:h-6 text-burgundy" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 space-y-5 sm:space-y-6 no-scrollbar">
              {items.length > 0 ? (
                items.map((item) => (
                  <div key={item.id} className="flex gap-3.5 sm:gap-5 group">
                    <div className="w-20 h-24 sm:w-24 sm:h-32 bg-cream-dark rounded-xl sm:rounded-2xl overflow-hidden shrink-0 border border-gold-light">
                      <img
                        src={item.image}
                        alt={item.name}
                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                      />
                    </div>
                    <div className="flex-1 flex flex-col justify-between min-w-0 py-0.5">
                      <div className="flex justify-between items-start gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-serif font-bold text-burgundy truncate">
                            {item.name}
                          </h3>
                          <p className="text-[10px] font-black uppercase tracking-widest text-text-main/40 truncate">
                            {item.category}
                          </p>
                        </div>
                        <button
                          onClick={() => removeFromCart(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center text-text-main/30 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between pt-2">
                        <div className="flex items-center bg-cream-dark rounded-xl border border-gold-light p-0.5">
                          <button
                            onClick={() => updateQuantity(item.id, item.quantity - 1)}
                            aria-label="Decrease quantity"
                            className="w-7 h-7 flex items-center justify-center hover:bg-white rounded-lg text-burgundy transition-colors"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-7 text-center text-xs font-mono font-black text-burgundy tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() => updateQuantity(item.id, item.quantity + 1)}
                            aria-label="Increase quantity"
                            className="w-7 h-7 flex items-center justify-center hover:bg-white rounded-lg text-burgundy transition-colors"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="text-sm font-mono font-bold text-burgundy tabular-nums">
                          {formatINR(item.price * item.quantity)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-5 py-12">
                  <div className="w-20 h-20 rounded-full bg-cream-dark border border-gold-light flex items-center justify-center text-gold">
                    <ShoppingBag className="w-9 h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-lg sm:text-xl font-serif font-bold text-burgundy">
                      Your cart is empty
                    </h3>
                    <p className="text-xs sm:text-sm text-text-main/60 max-w-[210px]">
                      Explore our collections to find the perfect gift.
                    </p>
                  </div>
                  <Link to="/shop" onClick={closeCart} className="btn-primary w-full">
                    Start Shopping
                  </Link>
                </div>
              )}
            </div>

            {items.length > 0 && (
              <div className="p-4 sm:p-6 md:p-8 border-t border-gold-light bg-cream-dark space-y-4">
                <div className="space-y-2 sm:space-y-2.5">
                  <div className="flex justify-between text-xs sm:text-sm">
                    <span className="font-bold text-text-main/70">Subtotal</span>
                    <span className="font-sans font-bold text-burgundy tabular-nums">
                      {formatINR(subtotal)}
                    </span>
                  </div>
                  <div className="pt-2.5 sm:pt-3 border-t border-gold-light flex justify-between items-baseline">
                    <span className="text-base sm:text-lg font-serif font-black text-burgundy">
                      Total
                    </span>
                    <span className="text-lg sm:text-xl font-sans font-black text-burgundy tabular-nums">
                      {formatINR(subtotal)}
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  <Link
                    to="/checkout"
                    onClick={closeCart}
                    className="btn-primary w-full h-12 sm:h-14 text-base sm:text-lg"
                  >
                    Checkout Now
                    <ArrowRight className="w-5 h-5" />
                  </Link>
                  <div className="flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-widest text-text-main/40">
                    <ShieldCheck className="w-3 h-3 text-gold" />
                    Pay securely by UPI. Delivery is free.
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
