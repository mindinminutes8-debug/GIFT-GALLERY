import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Gift,
  Heart,
  Loader2,
  MessageCircle,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { CATEGORIES } from '../data/storeConfig';
import {
  optOutWhatsAppMarketing,
  saveCustomerOccasionProfile,
} from '../services/occasionMarketingService';
import type { CustomerSpecialDate } from '../types/marketing';

function getTodayIstIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const SPECIAL_DATE_TYPES: Array<{ value: CustomerSpecialDate['occasionType']; label: string }> = [
  { value: 'birthday', label: 'Birthday' },
  { value: 'anniversary', label: 'Anniversary' },
  { value: 'wedding', label: 'Wedding' },
  { value: 'graduation', label: 'Graduation' },
  { value: 'housewarming', label: 'Housewarming' },
  { value: 'baby_shower', label: 'Baby Shower' },
  { value: 'custom', label: 'Other Special Date' },
];

export const MySpecialOccasionsSection: React.FC = () => {
  const {
    user,
    occasionProfile,
    specialDates: loadedSpecialDates,
    occasionSchemaReady,
    occasionProfileLoading,
    refreshOccasionProfile,
  } = useAuth();
  const { showToast } = useToast();
  const todayIst = useMemo(() => getTodayIstIso(), []);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [weddingAnniversary, setWeddingAnniversary] = useState('');
  const [partnerBirthday, setPartnerBirthday] = useState('');
  const [preferredCategories, setPreferredCategories] = useState<string[]>([]);
  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [specialDates, setSpecialDates] = useState<CustomerSpecialDate[]>([]);

  const [newDateLabel, setNewDateLabel] = useState('');
  const [newDateRelation, setNewDateRelation] = useState('');
  const [newDateType, setNewDateType] = useState<CustomerSpecialDate['occasionType']>('birthday');
  const [newDateValue, setNewDateValue] = useState('');

  const [saving, setSaving] = useState(false);
  const [optingOut, setOptingOut] = useState(false);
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
    setSpecialDates(loadedSpecialDates || []);
  }, [user, occasionProfile, loadedSpecialDates]);

  if (!user) return null;

  const toggleCategory = (slug: string) => {
    setPreferredCategories((prev) =>
      prev.includes(slug) ? prev.filter((c) => c !== slug) : [...prev, slug]
    );
  };

  const handleAddSpecialDate = () => {
    if (newDateLabel.trim().length < 2 || !newDateValue) {
      showToast('Enter both an occasion label and date to add.', 'error');
      return;
    }
    setSpecialDates((prev) => [
      ...prev,
      {
        label: newDateLabel.trim(),
        relation: newDateRelation.trim(),
        occasionType: newDateType,
        occasionDate: newDateValue,
      },
    ]);
    setNewDateLabel('');
    setNewDateRelation('');
    setNewDateValue('');
  };

  const handleRemoveSpecialDate = (index: number) => {
    setSpecialDates((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Full Name is required (at least 2 characters).');
      return;
    }
    if (phone.replace(/\D/g, '').length < 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!dateOfBirth) {
      setError('Date of Birth is mandatory.');
      return;
    }
    if (dateOfBirth > todayIst) {
      setError('Date of Birth cannot be a future date.');
      return;
    }
    if (weddingAnniversary && weddingAnniversary > todayIst) {
      setError('Wedding Anniversary cannot be in the future.');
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
        consentSource: 'profile_my_special_occasions',
        specialDates,
      });
      await refreshOccasionProfile();
      showToast('Your special occasion details have been saved!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save occasion details.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickOptOut = async () => {
    setOptingOut(true);
    try {
      await optOutWhatsAppMarketing();
      setWhatsappConsent(false);
      await refreshOccasionProfile();
      showToast('You have opted out of promotional WhatsApp messages.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update consent.', 'error');
    } finally {
      setOptingOut(false);
    }
  };

  return (
    <section className="bg-white rounded-3xl border border-gold-light p-6 sm:p-8 shadow-sm space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-gold-light/50">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-gold text-[10px] font-black uppercase tracking-widest">
            <Sparkles className="w-3.5 h-3.5" /> Personalized Celebrations
          </div>
          <h2 className="text-xl sm:text-2xl font-serif font-black text-burgundy">
            My Special Occasions
          </h2>
          <p className="text-xs sm:text-sm text-stone-600 max-w-2xl">
            Gift Gallery remembers your special moments. Keep your occasion details updated to receive personalized surprises.
          </p>
        </div>
        <div className="w-12 h-12 rounded-2xl bg-cream-dark border border-gold-light flex items-center justify-center shrink-0">
          <Gift className="w-6 h-6 text-burgundy" />
        </div>
      </div>

      {occasionProfileLoading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs font-bold text-stone-500">
          <Loader2 className="w-4 h-4 animate-spin text-burgundy" />
          Loading your special occasion profile...
        </div>
      ) : !occasionSchemaReady ? (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <p className="font-bold">Occasion profile storage is being initialized.</p>
            <p className="mt-0.5 text-amber-800">
              Your store administrator needs to apply the Smart Occasion Marketing database migration to activate occasion storage.
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Personal & Mandatory Fields */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Full Name <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/30 text-sm focus:outline-none focus:border-burgundy"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Mobile Number <span className="text-red-600">*</span>
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit mobile number"
                className="w-full px-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/30 text-sm focus:outline-none focus:border-burgundy"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Date of Birth <span className="text-red-600">*</span>
              </label>
              <input
                type="date"
                required
                max={todayIst}
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/30 text-sm focus:outline-none focus:border-burgundy"
              />
            </div>
          </div>

          {/* Optional Occasion Dates */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Email Address <span className="text-stone-400 font-normal">(Optional)</span>
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/30 text-sm focus:outline-none focus:border-burgundy"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Wedding Anniversary <span className="text-stone-400 font-normal">(Optional)</span>
              </label>
              <input
                type="date"
                max={todayIst}
                value={weddingAnniversary}
                onChange={(e) => setWeddingAnniversary(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/30 text-sm focus:outline-none focus:border-burgundy"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Partner's Birthday <span className="text-stone-400 font-normal">(Optional)</span>
              </label>
              <input
                type="date"
                max={todayIst}
                value={partnerBirthday}
                onChange={(e) => setPartnerBirthday(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gold-light/80 bg-cream/30 text-sm focus:outline-none focus:border-burgundy"
              />
            </div>
          </div>

          {/* Preferred Gift Categories */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-stone-700">
              Preferred Gift Categories (Optional)
            </label>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => {
                const selected = preferredCategories.includes(cat.slug);
                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => toggleCategory(cat.slug)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                      selected
                        ? 'bg-burgundy text-gold border-burgundy'
                        : 'bg-cream-dark/40 text-stone-700 border-gold-light/70 hover:border-burgundy/40'
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Important Special Dates */}
          <div className="space-y-3 pt-4 border-t border-gold-light/40">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-widest text-burgundy flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-gold" /> Important Special Dates (Family & Milestones)
              </h3>
            </div>

            {specialDates.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {specialDates.map((sd, idx) => (
                  <div
                    key={`${sd.label}-${sd.occasionDate}-${idx}`}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-cream-dark/50 border border-gold-light/60"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-burgundy truncate flex items-center gap-1.5">
                        <Heart className="w-3 h-3 text-gold shrink-0" />
                        {sd.label}
                      </p>
                      <p className="text-[11px] text-stone-600">
                        {sd.occasionDate}
                        {sd.relation ? ` • ${sd.relation}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveSpecialDate(idx)}
                      aria-label={`Remove ${sd.label}`}
                      className="p-1.5 text-stone-400 hover:text-red-600 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end bg-cream-dark/30 p-3.5 rounded-2xl border border-gold-light/50">
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-bold text-stone-600 mb-1">Occasion Name</label>
                <input
                  type="text"
                  value={newDateLabel}
                  onChange={(e) => setNewDateLabel(e.target.value)}
                  placeholder="e.g., Mom's Birthday"
                  className="w-full px-3 py-2 rounded-xl border border-gold-light/80 bg-white text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-bold text-stone-600 mb-1">Relation</label>
                <input
                  type="text"
                  value={newDateRelation}
                  onChange={(e) => setNewDateRelation(e.target.value)}
                  placeholder="e.g., Mother"
                  className="w-full px-3 py-2 rounded-xl border border-gold-light/80 bg-white text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-stone-600 mb-1">Type</label>
                <select
                  value={newDateType}
                  onChange={(e) =>
                    setNewDateType(e.target.value as CustomerSpecialDate['occasionType'])
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-gold-light/80 bg-white text-xs"
                >
                  {SPECIAL_DATE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-stone-600 mb-1">Date</label>
                <input
                  type="date"
                  value={newDateValue}
                  onChange={(e) => setNewDateValue(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-gold-light/80 bg-white text-xs"
                />
              </div>
              <div className="sm:col-span-1">
                <button
                  type="button"
                  onClick={handleAddSpecialDate}
                  className="w-full h-[34px] rounded-xl bg-burgundy text-gold hover:bg-burgundy-light flex items-center justify-center transition-colors"
                  title="Add Special Date"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* WhatsApp Promotional Consent Controls */}
          <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <label className="flex items-start gap-3 cursor-pointer flex-1">
              <input
                type="checkbox"
                checked={whatsappConsent}
                onChange={(e) => setWhatsappConsent(e.target.checked)}
                className="mt-1 w-4 h-4 rounded border-emerald-400 text-burgundy focus:ring-burgundy"
              />
              <span className="text-xs text-stone-800 leading-relaxed">
                <strong className="text-emerald-900 flex items-center gap-1.5 mb-0.5">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
                  WhatsApp Promotional Greetings & Surprises
                </strong>
                Receive personalized occasion wishes and exclusive shopping surprises on WhatsApp. You can opt out anytime (or reply STOP on WhatsApp).
              </span>
            </label>
            {occasionProfile?.whatsappMarketingConsent && (
              <button
                type="button"
                disabled={optingOut}
                onClick={handleQuickOptOut}
                className="px-3.5 py-2 rounded-xl bg-white border border-red-200 text-red-700 hover:bg-red-50 text-xs font-bold shrink-0 disabled:opacity-50"
              >
                {optingOut ? 'Updating...' : 'Opt Out Now'}
              </button>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-3 rounded-xl bg-burgundy hover:bg-burgundy-light text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving Occasion Details...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-gold" />
                  Save Special Occasions
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
