import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Gift,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Sparkles,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { STORE_INFO } from '../data/storeConfig';
import {
  createBookingAppointment,
  validateBookingAppointmentInput,
} from '../services/supabaseApiService';
import { BookingAppointment } from '../types/store';

const APPOINTMENT_TYPES = [
  'In-Store Gift Consultation',
  'Corporate & Bulk Gifting',
  'Wedding & Festive Hampers',
  'Custom Personalized Gift Design',
  'Video / Phone Concierge Call',
];

const TIME_SLOTS = [
  '10:00 AM - 11:00 AM',
  '11:00 AM - 12:00 PM',
  '12:00 PM - 01:00 PM',
  '02:00 PM - 03:00 PM',
  '03:00 PM - 04:00 PM',
  '04:00 PM - 05:00 PM',
  '05:00 PM - 06:00 PM',
  '06:00 PM - 07:00 PM',
  '07:00 PM - 08:00 PM',
];

const OCCASION_OPTIONS = [
  'Birthday',
  'Anniversary',
  'Wedding / Engagement',
  'Corporate Event / Client Gifting',
  'Festival / Diwali / Rakhi',
  'Baby Shower / Kids',
  'Housewarming',
  'Other Special Occasion',
];

const BUDGET_OPTIONS = [
  'Under ₹2,000',
  '₹2,000 – ₹5,000',
  '₹5,000 – ₹15,000',
  '₹15,000 – ₹50,000',
  '₹50,000+ (Bulk / Corporate)',
];

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const BookAppointmentPage: React.FC = () => {
  const { user, userProfile } = useAuth();
  const { showToast } = useToast();
  const todayIso = getTodayIsoDate();

  const [form, setForm] = useState({
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    appointmentType: APPOINTMENT_TYPES[0],
    preferredDate: todayIso,
    preferredTime: TIME_SLOTS[1],
    occasion: OCCASION_OPTIONS[0],
    estimatedBudget: BUDGET_OPTIONS[1],
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<BookingAppointment | null>(null);

  useEffect(() => {
    if (user || userProfile) {
      setForm((prev) => ({
        ...prev,
        customerName: prev.customerName || userProfile?.name || user?.displayName || '',
        customerEmail: prev.customerEmail || userProfile?.email || user?.email || '',
      }));
    }
  }, [user, userProfile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const payload = {
      customerName: form.customerName.trim(),
      customerEmail: form.customerEmail.trim(),
      customerPhone: form.customerPhone.trim(),
      appointmentType: form.appointmentType.trim(),
      preferredDate: form.preferredDate.trim(),
      preferredTime: form.preferredTime.trim(),
      occasion: form.occasion.trim(),
      estimatedBudget: form.estimatedBudget.trim(),
      notes: form.notes.trim(),
    };

    const validationError = validateBookingAppointmentInput(payload);
    if (validationError) {
      setErrorMessage(validationError);
      showToast(validationError, 'error');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createBookingAppointment(payload);
      setConfirmedBooking(created);
      showToast(`Appointment booked! Reference: ${created.bookingCode}`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to book appointment right now.';
      setErrorMessage(message);
      showToast(message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-8 sm:py-12 md:py-16 space-y-10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Left Info Column */}
        <div className="lg:col-span-5 space-y-6">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-gold">
              <Sparkles className="w-3.5 h-3.5" /> Personal Gifting Studio
            </span>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-black text-burgundy leading-tight">
              Book an Appointment
            </h1>
            <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
              Schedule a private one-on-one session with our gifting specialists for curated
              hampers, wedding favors, corporate gifting, or bespoke personalized keepsakes.
            </p>
          </div>

          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-white border border-gold-light/70 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-burgundy flex items-center gap-2">
                <Gift className="w-4 h-4 text-gold" /> What to Expect
              </h3>
              <ul className="space-y-2 text-xs sm:text-sm text-stone-600">
                <li className="flex items-start gap-2">
                  <span className="text-gold font-black">•</span>
                  <span>Dedicated 45-minute in-store or video consultation with a stylist</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-gold font-black">•</span>
                  <span>Live preview of luxury gift boxes, ribbons, and engraving finishes</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-gold font-black">•</span>
                  <span>Custom bulk pricing for corporate, wedding, and festive orders</span>
                </li>
              </ul>
            </div>

            <div className="p-5 rounded-2xl bg-white border border-gold-light/70 shadow-xs flex items-start gap-4">
              <div className="w-11 h-11 bg-cream-dark rounded-xl flex items-center justify-center shrink-0 text-burgundy">
                <MapPin className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="font-bold text-burgundy text-sm">Andheri East Flagship Studio</h4>
                <p className="text-xs text-stone-600 leading-relaxed">
                  {STORE_INFO.address.fullAddress}
                </p>
                <p className="text-xs text-stone-500 flex items-center gap-1.5 pt-1">
                  <Clock className="w-3.5 h-3.5 text-gold shrink-0" />
                  {STORE_INFO.hours.workingDays} • {STORE_INFO.hours.timing}
                </p>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white border border-gold-light/70 shadow-xs flex items-start gap-4">
              <div className="w-11 h-11 bg-cream-dark rounded-xl flex items-center justify-center shrink-0 text-burgundy">
                <Phone className="w-5 h-5" />
              </div>
              <div className="space-y-2 flex-1">
                <h4 className="font-bold text-burgundy text-sm">Need Urgent Assistance?</h4>
                <a
                  href={STORE_INFO.phone.tel}
                  className="text-stone-900 font-sans text-base font-extrabold tracking-wide tabular-nums hover:text-burgundy block"
                >
                  {STORE_INFO.phone.display}
                </a>
                <a
                  href={STORE_INFO.socialLinks.whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] text-white text-xs font-bold hover:bg-[#1ebd5b] transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" /> Chat on WhatsApp
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Right Form / Confirmation Column */}
        <div className="lg:col-span-7 bg-white border border-gold-light/80 rounded-3xl p-6 sm:p-10 shadow-md">
          {confirmedBooking ? (
            <div className="py-6 sm:py-10 text-center space-y-6">
              <div className="w-16 h-16 bg-emerald-50 border border-emerald-200 rounded-full flex items-center justify-center mx-auto text-emerald-600">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-widest text-gold">
                  Appointment Requested
                </span>
                <h2 className="text-2xl sm:text-3xl font-serif font-black text-burgundy">
                  Booking Confirmed
                </h2>
                <p className="text-sm text-stone-600 max-w-md mx-auto">
                  Thank you, <strong className="text-burgundy">{confirmedBooking.customerName}</strong>.
                  Your appointment details have been saved and our concierge will reach out shortly
                  to confirm your visit.
                </p>
              </div>

              <div className="bg-cream-dark border border-gold-light rounded-2xl p-5 text-left max-w-md mx-auto space-y-3 text-xs sm:text-sm">
                <div className="flex items-center justify-between pb-2.5 border-b border-gold-light/60">
                  <span className="text-stone-500 font-semibold">Booking Reference</span>
                  <span className="font-mono font-black text-burgundy tracking-wider">
                    {confirmedBooking.bookingCode}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">Consultation Type</span>
                  <span className="font-bold text-stone-800 text-right">
                    {confirmedBooking.appointmentType}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">Preferred Date</span>
                  <span className="font-bold text-stone-800">{confirmedBooking.preferredDate}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">Preferred Time</span>
                  <span className="font-bold text-stone-800">{confirmedBooking.preferredTime}</span>
                </div>
                {confirmedBooking.occasion && (
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500">Occasion</span>
                    <span className="font-bold text-stone-800">{confirmedBooking.occasion}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmedBooking(null);
                    setForm((prev) => ({ ...prev, notes: '' }));
                  }}
                  className="h-11 px-5 rounded-xl bg-cream-dark border border-gold-light text-burgundy text-xs font-bold hover:bg-gold/20 transition-colors"
                >
                  Book Another Appointment
                </button>
                <Link to="/shop" className="btn-primary h-11 px-6 text-xs inline-flex items-center">
                  Explore Gift Catalog
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <h2 className="text-xl sm:text-2xl font-serif font-bold text-burgundy">
                  Schedule Your Visit or Call
                </h2>
                <p className="text-xs text-stone-500 mt-1">
                  Fill in your preferred date, time, and gifting details below.
                </p>
              </div>

              {errorMessage && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-gold" /> Full Name *
                  </label>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={form.customerName}
                    onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                    className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                    placeholder="e.g. Priya Deshmukh"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                    Email Address *
                  </label>
                  <input
                    required
                    type="email"
                    maxLength={180}
                    value={form.customerEmail}
                    onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
                    className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                    placeholder="name@example.com"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                    Phone / WhatsApp Number *
                  </label>
                  <input
                    required
                    type="tel"
                    maxLength={25}
                    value={form.customerPhone}
                    onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
                    className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                    placeholder="+91 98200 12345"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                  Appointment Type *
                </label>
                <select
                  required
                  value={form.appointmentType}
                  onChange={(e) => setForm({ ...form, appointmentType: e.target.value })}
                  className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm font-medium text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                >
                  {APPOINTMENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-gold" /> Preferred Date *
                  </label>
                  <input
                    required
                    type="date"
                    min={todayIso}
                    value={form.preferredDate}
                    onChange={(e) => setForm({ ...form, preferredDate: e.target.value })}
                    className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-gold" /> Preferred Time Slot *
                  </label>
                  <select
                    required
                    value={form.preferredTime}
                    onChange={(e) => setForm({ ...form, preferredTime: e.target.value })}
                    className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm font-medium text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                  >
                    {TIME_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                    Occasion
                  </label>
                  <select
                    value={form.occasion}
                    onChange={(e) => setForm({ ...form, occasion: e.target.value })}
                    className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm font-medium text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                  >
                    {OCCASION_OPTIONS.map((occ) => (
                      <option key={occ} value={occ}>
                        {occ}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                    Estimated Budget
                  </label>
                  <select
                    value={form.estimatedBudget}
                    onChange={(e) => setForm({ ...form, estimatedBudget: e.target.value })}
                    className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm font-medium text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                  >
                    {BUDGET_OPTIONS.map((budget) => (
                      <option key={budget} value={budget}>
                        {budget}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                  Gift Preferences or Notes (Optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={1500}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full bg-cream-dark border border-gold-light rounded-xl p-4 text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy resize-none"
                  placeholder="Share quantities, preferred gift items, personalization ideas, or delivery dates..."
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="btn-primary w-full h-12 text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Saving Appointment...
                  </>
                ) : (
                  <>
                    <Calendar className="w-4 h-4" /> Confirm Appointment Booking
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
