import React from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { MessageCircle } from 'lucide-react';
import { STORE_INFO } from '../data/storeConfig';

export const WhatsAppFloat: React.FC = () => {
  const isProductPage = useLocation().pathname.startsWith('/product/');

  return (
    <motion.a
      href={STORE_INFO.socialLinks.whatsapp}
      target="_blank"
      rel="noopener noreferrer"
      initial={{ scale: 0, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.95 }}
      className={`fixed right-3 sm:right-6 z-40 bg-[#25D366] text-white rounded-full shadow-xl hover:shadow-2xl flex items-center gap-2 min-w-[44px] min-h-[44px] p-3 sm:px-4 sm:py-2.5 transition-all border border-white/20 active:scale-95 ${
        isProductPage ? 'bottom-24 md:bottom-6' : 'bottom-[70px] md:bottom-6'
      }`}
      aria-label="Chat with us on WhatsApp"
    >
      <MessageCircle className="w-5 h-5 sm:w-6 sm:h-6 fill-current text-white shrink-0" />
      <span className="hidden sm:inline font-bold text-xs tracking-wide whitespace-nowrap">
        Chat with us
      </span>
    </motion.a>
  );
};
