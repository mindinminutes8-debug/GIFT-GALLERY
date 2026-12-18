import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Gift, Home } from 'lucide-react';

export const NotFoundPage: React.FC = () => {
  useEffect(() => {
    document.title = 'Page Not Found (404) | Gift Gallery';
    let robotsTag = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robotsTag) {
      robotsTag = document.createElement('meta');
      robotsTag.setAttribute('name', 'robots');
      document.head.appendChild(robotsTag);
    }
    robotsTag.setAttribute('content', 'noindex, nofollow');
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 py-24 sm:py-32 text-center space-y-10">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="space-y-6"
      >
        <div className="w-24 h-24 rounded-full bg-cream-dark border-2 border-gold-light flex items-center justify-center mx-auto">
          <Gift className="w-10 h-10 text-burgundy" />
        </div>
        <div className="space-y-3">
          <span className="text-xs font-black uppercase tracking-[0.3em] text-gold">404</span>
          <h1 className="text-4xl sm:text-6xl font-serif font-black text-burgundy uppercase">
            Page Not Found
          </h1>
          <p className="text-sm sm:text-base text-text-main/60 max-w-md mx-auto">
            The gallery wing or gift treasure you're looking for may have moved or been archived.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link to="/" className="btn-primary px-6 py-3 text-sm">
            <Home className="w-4 h-4" />
            Return Home
          </Link>
          <Link to="/shop" className="btn-secondary px-6 py-3 text-sm">
            Explore Gifts
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </motion.div>
    </div>
  );
};
