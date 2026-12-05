import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2, Lock, Mail, ShieldCheck } from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../lib/supabase';

interface AdminLoginScreenProps {
  onSignedIn: (session: Session) => void;
}

export const AdminLoginScreen: React.FC<AdminLoginScreenProps> = ({ onSignedIn }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter both your admin email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const client = await getSupabaseClient();
      const { data, error } = await client.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error) {
        console.warn('[Supabase Admin Auth] Sign-in failed:', error);
        setErrorMessage(
          error.message || 'Invalid admin email or password. Please check your credentials.'
        );
        return;
      }

      if (!data.session) {
        setErrorMessage('Sign-in succeeded but no active session was returned. Please try again.');
        return;
      }

      onSignedIn(data.session);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to reach Supabase authentication. Please try again.';
      setErrorMessage(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[80vh] bg-cream flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white border border-gold-light rounded-3xl shadow-2xl shadow-burgundy/10 overflow-hidden">
        <div className="bg-burgundy text-white px-7 py-7 space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 text-gold text-[10px] font-black uppercase tracking-widest">
            <ShieldCheck className="w-3.5 h-3.5" /> Supabase Admin Auth
          </div>
          <h1 className="text-2xl font-serif font-black tracking-tight">Gift Gallery Admin</h1>
          <p className="text-xs text-white/70">
            Sign in with your Supabase administrator account to manage catalog products and customer
            appointments.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-7 space-y-5">
          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="admin-email"
              className="text-xs font-bold uppercase tracking-wider text-stone-600 block"
            >
              Admin Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@example.com"
                className="w-full h-12 pl-10 pr-4 rounded-xl bg-cream-dark border border-gold-light text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="admin-password"
              className="text-xs font-bold uppercase tracking-wider text-stone-600 block"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="admin-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full h-12 pl-10 pr-4 rounded-xl bg-cream-dark border border-gold-light text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn-primary w-full h-12 text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Signing In...
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" /> Sign In to Admin Panel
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
        </form>
      </div>
    </div>
  );
};
