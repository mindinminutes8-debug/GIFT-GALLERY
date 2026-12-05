import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AlertCircle, CreditCard, MessageCircle, ShoppingBag } from 'lucide-react';
import { STORE_INFO } from '../data/storeConfig';

export const CheckoutCancelPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-cream py-12 md:py-20 flex items-center justify-center">
      <div className="max-w-xl mx-auto px-4 sm:px-6 w-full">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-white rounded-3xl border border-gold-light/80 p-8 sm:p-12 shadow-xl shadow-burgundy/5 text-center space-y-6"
        >
          <div className="w-20 h-20 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center mx-auto border-2 border-amber-200">
            <AlertCircle className="w-12 h-12" />
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-100 text-amber-800 rounded-full text-xs font-bold uppercase tracking-wider">
              Payment Not Completed
            </div>
            <h1 className="text-3xl font-serif font-black text-burgundy">Checkout Was Cancelled</h1>
            <p className="text-stone-600 text-sm leading-relaxed max-w-md mx-auto">
              Your Stripe payment session was not completed. No charges were made to your account,
              and your selected gift treasures remain securely saved in your cart.
            </p>
          </div>

          <div className="bg-cream-dark rounded-2xl p-4 text-xs text-stone-700 border border-gold-light/60 space-y-1">
            <p className="font-bold text-burgundy">Want to try a different payment method?</p>
            <p className="text-stone-600">
              You can also pay via instant <strong>UPI (GPay / PhonePe)</strong> or{' '}
              <strong>Direct Bank Transfer</strong> at checkout.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link
              to="/checkout"
              className="w-full sm:w-auto px-6 py-3.5 bg-burgundy hover:bg-burgundy-light text-white font-bold text-sm rounded-xl transition-all flex items-center justify-center gap-2 shadow-sm active:scale-95"
            >
              <CreditCard className="w-4 h-4 text-gold" />
              Return to Checkout
            </Link>
            <a
              href={STORE_INFO.socialLinks.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto px-6 py-3.5 bg-[#25D366] hover:bg-[#1ebd5b] text-white font-bold text-sm rounded-xl transition-all flex items-center justify-center gap-2 active:scale-95"
            >
              <MessageCircle className="w-4 h-4 fill-current" />
              Help on WhatsApp
            </a>
          </div>

          <div className="pt-2">
            <Link
              to="/cart"
              className="text-xs font-bold text-stone-500 hover:text-burgundy inline-flex items-center gap-1"
            >
              <ShoppingBag className="w-3.5 h-3.5" /> Back to shopping bag
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
