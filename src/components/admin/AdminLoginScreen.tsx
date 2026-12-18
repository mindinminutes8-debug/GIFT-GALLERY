import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Chrome,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import { useAuth } from '../../contexts/AuthContext';

interface AdminLoginScreenProps {
  onSignedIn?: (session: Session) => void;
}

export const AdminLoginScreen: React.FC<AdminLoginScreenProps> = () => {
  const { user, isAdmin, signInWithGoogle, logout } = useAuth();
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleGoogleAdminSignIn = async () => {
    setErrorMessage(null);
    setGoogleSubmitting(true);
    try {
      if (user && !isAdmin) {
        await logout();
      }
      await signInWithGoogle();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Google sign-in failed. Please try again with an authorized owner account.';
      setErrorMessage(msg);
    } finally {
      setGoogleSubmitting(false);
    }
  };

  return (
    <div className="min-h-[80vh] bg-cream flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white border border-gold-light rounded-3xl shadow-2xl shadow-burgundy/10 overflow-hidden">
        <div className="bg-burgundy text-white px-7 py-7 space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 text-gold text-[10px] font-black uppercase tracking-widest">
            <ShieldCheck className="w-3.5 h-3.5" /> Owner & Admin Access
          </div>
          <h1 className="text-2xl font-serif font-black tracking-tight">Gift Gallery Admin</h1>
          <p className="text-xs text-white/75">
            Sign in with your authorized store owner Google account to manage products, orders,
            and appointments.
          </p>
        </div>

        <div className="p-7 space-y-5">
          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {user && !isAdmin && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Currently signed in as <strong>{user.email || 'a customer account'}</strong>, which
                does not have admin access. Switch to an authorized owner Google account below.
              </span>
            </div>
          )}

          <button
            type="button"
            disabled={googleSubmitting}
            onClick={handleGoogleAdminSignIn}
            className="w-full h-12 rounded-xl bg-cream-dark hover:bg-gold/15 border border-gold-light text-burgundy text-sm font-bold flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
          >
            {googleSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Connecting Google Account...
              </>
            ) : (
              <>
                <Chrome className="w-4 h-4 text-burgundy" />
                {user && !isAdmin
                  ? 'Switch to Authorized Google Account'
                  : 'Continue with Authorized Google Account'}
              </>
            )}
          </button>

          <div className="pt-2 border-t border-gold-light/50 text-center">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-500 hover:text-burgundy transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Return to Storefront
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
