import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Gift,
  Heart,
  Loader2,
  LogOut,
  MessageCircle,
  Phone,
  Sparkles,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { CATEGORIES } from '../data/storeConfig';
import { saveCustomerOccasionProfile } from '../services/occasionMarketingService';

function getTodayIstIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Mandatory Profile & Date of Birth completion gate.
 * Shown once after login if a customer has not completed mandatory DOB + Full Name + Mobile.
 * Customers cannot proceed to shopping/cart/checkout until DOB is saved.
 * Marketing WhatsApp consent is explicitly separate and optional.
 */
export const MandatoryProfileModal: React.FC = () => {
  const {
    user,
    isAdmin,
    occasionProfile,
    occasionSchemaReady,
    occasionProfileLoading,
    profileComplete,
    refreshOccasionProfile,
    logout,
  } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();

  const todayIst = useMemo(() => getTodayIstIso(), []);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [weddingAnniversary, setWeddingAnniversary] = useState('');
  const [partnerBirthday, setPartnerBirthday] = useState('');
  const [preferredCategories, setPreferredCategories] = useState<string[]>([]);
  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setFullName(occasionProfile?.fullName || user.displayName || '');
    setPhone(occasionProfile?.phone || '');
    setEmail(occasionProfile?.email || user.email || '');
    setDateOfBirth(occasionProfile?.dateOfBirth || '');
    setWeddingAnniversary(occasionProfile?.weddingAnniversary || '');
    setPartnerBirthday(occasionProfile?.partnerBirthday || '');
    setPreferredCategories(occasionProfile?.preferredGiftCategories || []);
    setWhatsappConsent(Boolean(occasionProfile?.whatsappMarketingConsent));
  }, [user, occasionProfile]);

  // Do not block admins, signed-out visitors, login/admin routes, or customers who already completed DOB
  const isExemptRoute =
    location.pathname.startsWith('/admin') ||
    location.pathname.startsWith('/login') ||
    location.pathname.startsWith('/privacy-policy') ||
    location.pathname.startsWith('/terms-of-service');

  if (!user || isAdmin || isExemptRoute || occasionProfileLoading || !occasionSchemaReady || profileComplete) {
    return null;
  }

  const toggleCategory = (slug: string) => {
    setPreferredCategories((prev) =>
      prev.includes(slug) ? prev.filter((c) => c !== slug) : [...prev, slug]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!dateOfBirth) {
      setError('Date of Birth is mandatory to continue shopping at Gift Gallery.');
      return;
    }
    if (dateOfBirth > todayIst) {
      setError('Date of Birth cannot be a future date.');
      return;
    }
    if (weddingAnniversary && weddingAnniversary > todayIst) {
      setError('Wedding Anniversary date cannot be in the future.');
      return;
    }
    if (partnerBirthday && partnerBirthday > todayIst) {
      setError("Partner's Birthday cannot be in the future.");
      return;
    }

    setSaving(true);
    try {
      await saveCustomerOccasionProfile({
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || user.email || '',
        dateOfBirth,
        weddingAnniversary: weddingAnniversary || undefined,
        partnerBirthday: partnerBirthday || undefined,
        preferredGiftCategories: preferredCategories,
        whatsappMarketingConsent: whatsappConsent,
        consentSource: 'mandatory_profile_completion',
      });
      await refreshOccasionProfile();
      showToast('Profile completed! Welcome to Gift Gallery.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile details.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-burgundy/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mandatory-profile-heading"
    >
      <div className="bg-white rounded-3xl border border-gold-light shadow-2xl max-w-2xl w-full my-auto overflow-hidden">
        {/* Header */}
        <div className="bg-burgundy text-white px-6 py-5 sm:px-8 sm:py-6 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-gold text-[10px] font-black uppercase tracking-widest">
              <Sparkles className="w-3.5 h-3.5" /> Complete Your Gift Gallery Profile
            </div>
            <h2
              id="mandatory-profile-heading"
              className="text-xl sm:text-2xl font-serif font-black"
            >
              Tell Us About Your Special Moments
            </h2>
            <p className="text-xs sm:text-sm text-white/75">
              Please complete your mandatory details once to unlock seamless shopping and personalized surprises.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-5 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Mandatory Details */}
          <div className="space-y-3">
            <p className="text-[11px] font-black uppercase tracking-widest text-burgundy flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-gold" /> Mandatory Information
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Full Name <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/40 text-sm focus:outline-none focus:border-burgundy"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Mobile Number <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit WhatsApp / mobile number"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/40 text-sm focus:outline-none focus:border-burgundy"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Date of Birth <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="date"
                    required
                    max={todayIst}
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/40 text-sm focus:outline-none focus:border-burgundy"
                  />
                </div>
                <p className="text-[11px] text-stone-500 mt-1">
                  Saved once — you will never be asked for this again.
                </p>
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Email Address <span className="text-stone-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/40 text-sm focus:outline-none focus:border-burgundy"
                />
              </div>
            </div>
          </div>

          {/* Optional Special Occasions */}
          <div className="space-y-3 pt-2 border-t border-gold-light/40">
            <p className="text-[11px] font-black uppercase tracking-widest text-burgundy flex items-center gap-1.5">
              <Heart className="w-3.5 h-3.5 text-gold" /> Special Occasions (Optional)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Wedding Anniversary
                </label>
                <input
                  type="date"
                  max={todayIst}
                  value={weddingAnniversary}
                  onChange={(e) => setWeddingAnniversary(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/40 text-sm focus:outline-none focus:border-burgundy"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Partner's Birthday
                </label>
                <input
                  type="date"
                  max={todayIst}
                  value={partnerBirthday}
                  onChange={(e) => setPartnerBirthday(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/40 text-sm focus:outline-none focus:border-burgundy"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5 flex items-center gap-1.5">
                <Gift className="w-3.5 h-3.5 text-gold" /> Preferred Gift Categories (Optional)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.slice(0, 10).map((cat) => {
                  const selected = preferredCategories.includes(cat.slug);
                  return (
                    <button
                      key={cat.slug}
                      type="button"
                      onClick={() => toggleCategory(cat.slug)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                        selected
                          ? 'bg-burgundy text-gold border-burgundy'
                          : 'bg-cream-dark/50 text-stone-700 border-gold-light/70 hover:border-burgundy/40'
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Separate Explicit WhatsApp Promotional Consent */}
          <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={whatsappConsent}
                onChange={(e) => setWhatsappConsent(e.target.checked)}
                className="mt-1 w-4 h-4 rounded border-emerald-400 text-burgundy focus:ring-burgundy"
              />
              <span className="text-xs text-stone-800 leading-relaxed">
                <strong className="text-emerald-900 flex items-center gap-1.5 mb-0.5">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
                  Yes, send me personalized occasion greetings & special surprises on WhatsApp (Optional)
                </strong>
                You may opt out anytime from your Profile or by replying STOP on WhatsApp. Declining promotional messages does not limit your ability to shop at Gift Gallery.
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3.5 rounded-2xl bg-burgundy hover:bg-burgundy-light text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving Profile...
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 text-gold" />
                Save & Continue Shopping
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
