import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Chrome,
  Gift,
  Heart,
  Loader2,
  Package,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';

export const LoginPage: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const { signInWithGoogle, user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const state = location.state as { from?: { pathname?: string }; adminRequired?: boolean } | null;
  const fromPath = state?.from?.pathname || '/profile';
  const adminRequired = !!state?.adminRequired;

  useEffect(() => {
    if (user) {
      navigate(fromPath, { replace: true });
    }
  }, [user, fromPath, navigate]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      showToast('Signed in with Google');
      navigate(fromPath, { replace: true });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Google sign in failed.';
      setAuthError(message);
      showToast(message, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center py-8 sm:py-16 md:py-20 px-3 sm:px-4 relative">
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 right-0 w-96 h-96 bg-gold/5 rounded-full -mr-48 -mt-48 blur-[100px]" />
        <div className="absolute bottom-0 left-0 w-96 h-96 bg-burgundy/5 rounded-full -ml-48 -mb-48 blur-[100px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative z-10 w-full max-w-5xl grid grid-cols-1 lg:grid-cols-2 bg-white rounded-2xl sm:rounded-[40px] shadow-2xl overflow-hidden border border-gold-light"
      >
        {/* Left Editorial Panel */}
        <div className="hidden lg:flex flex-col justify-between p-16 bg-burgundy text-white relative overflow-hidden">
          <div className="absolute inset-0">
            <img
              src="/assets/images/hero_gift_gallery_1794042641101.jpg"
              className="w-full h-full object-cover opacity-20"
              alt=""
            />
            <div className="absolute inset-0 bg-gradient-to-br from-burgundy via-burgundy/80 to-transparent" />
          </div>

          <div className="relative z-10 space-y-6">
            <Link to="/" className="text-2xl font-serif font-black uppercase tracking-tighter">
              Gift Gallery
            </Link>
            <div className="pt-20 space-y-4">
              <h2 className="text-5xl font-serif font-black uppercase leading-tight">
                Begin Your <br /> Gifting Story
              </h2>
              <p className="text-white/60 text-lg max-w-xs font-medium">
                Join our elite circle and unlock a world of curated treasures and personalized
                services.
              </p>
            </div>
          </div>

          <div className="relative z-10 grid grid-cols-2 gap-6 pt-20 border-t border-white/10">
            <div className="space-y-1">
              <p className="text-[10px] font-black uppercase tracking-widest text-white/40 leading-none">
                Curated items
              </p>
              <p className="text-2xl font-mono font-bold text-gold">500+</p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-black uppercase tracking-widest text-white/40 leading-none">
                Happy clients
              </p>
              <p className="text-2xl font-mono font-bold text-gold">10k+</p>
            </div>
          </div>
        </div>

        {/* Right Sign-In Panel */}
        <div className="p-6 sm:p-10 md:p-16 lg:p-20 flex flex-col justify-center">
          {adminRequired && (
            <div className="mb-6 p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-left">
              <ShieldCheck className="w-5 h-5 text-burgundy shrink-0" />
              <p className="text-xs font-bold text-burgundy">
                Sign in with your authorized administrator Google account to access the Admin
                Dashboard.
              </p>
            </div>
          )}

          <div className="mb-8 text-center lg:text-left">
            <h3 className="text-2xl sm:text-3xl font-serif font-black text-burgundy uppercase">
              Welcome to Gift Gallery
            </h3>
            <p className="text-xs sm:text-base text-text-main/60 mt-2 font-medium">
              Sign in securely with your Google account to track orders, redeem loyalty rewards,
              and save your favorite gifts.
            </p>
          </div>

          {authError && (
            <div className="mb-6 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <div className="space-y-4">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="btn-primary w-full h-14 text-base font-bold flex items-center justify-center gap-3 disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Chrome className="w-5 h-5" />
              )}
              {loading ? 'Signing in...' : 'Continue with Google'}
            </button>

            <p className="text-[11px] text-stone-500 text-center flex items-center justify-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              One-click verified sign-in — no separate password required.
            </p>
          </div>

          <div className="mt-8 pt-8 border-t border-gold-light/70 space-y-3">
            <p className="text-[10px] font-black uppercase tracking-widest text-text-main/40">
              Member Benefits
            </p>
            <div className="grid grid-cols-1 gap-2.5 text-xs text-stone-600">
              <div className="flex items-center gap-2.5">
                <Package className="w-4 h-4 text-gold shrink-0" />
                <span>Real-time order tracking &amp; digital invoices</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Gift className="w-4 h-4 text-gold shrink-0" />
                <span>Earn &amp; redeem Gift Gallery Loyalty Points on every order</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Heart className="w-4 h-4 text-gold shrink-0" />
                <span>Synced wishlist &amp; appointment concierge preferences</span>
              </div>
            </div>
          </div>

          <div className="mt-8 text-center lg:text-left">
            <Link
              to="/shop"
              className="text-xs font-bold text-text-main/50 hover:text-burgundy transition-colors"
            >
              Continue browsing catalog without signing in →
            </Link>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
