import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Send,
} from 'lucide-react';
import { STORE_INFO } from '../data/storeConfig';

export const ContactPage: React.FC = () => {
  const [submitted, setSubmitted] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', phone: '', message: '' });

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-8 sm:py-12 md:py-20 space-y-10 sm:space-y-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-12 lg:gap-16 items-start">
        <div className="lg:col-span-5 space-y-6 sm:space-y-8">
          <div className="space-y-2 sm:space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-gold">
              We are here to help
            </span>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-black text-burgundy">
              Contact Us
            </h1>
            <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
              Have a question about custom gift orders, bulk corporate gifting, or tracking your
              package? Reach out to our concierge team directly.
            </p>
          </div>

          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-white border border-gold-light/60 shadow-xs flex items-start gap-4">
              <div className="w-12 h-12 bg-cream-dark rounded-xl flex items-center justify-center shrink-0 text-burgundy">
                <Phone className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="font-bold text-burgundy text-sm mb-1">Call & WhatsApp Support</h4>
                <a
                  href={STORE_INFO.phone.tel}
                  className="text-stone-900 font-sans text-lg font-extrabold tracking-wide tabular-nums hover:text-burgundy block transition-colors"
                >
                  {STORE_INFO.phone.display}
                </a>
                <p className="text-xs text-stone-500 mt-1 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-gold shrink-0" />
                  {STORE_INFO.hours.workingDays} • {STORE_INFO.hours.timing}
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <a
                    href={STORE_INFO.phone.tel}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-burgundy text-white text-xs font-bold hover:bg-burgundy-light transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5" /> Call us
                  </a>
                  <a
                    href={STORE_INFO.socialLinks.whatsapp}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] text-white text-xs font-bold hover:bg-[#1ebd5b] transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </a>
                </div>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white border border-gold-light/60 shadow-xs flex items-start gap-4">
              <div className="w-12 h-12 bg-cream-dark rounded-xl flex items-center justify-center shrink-0 text-burgundy">
                <Mail className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="font-bold text-burgundy text-sm mb-1">Email Inquiries</h4>
                <a
                  href={`mailto:${STORE_INFO.email.support}`}
                  className="text-stone-800 text-sm hover:text-burgundy font-medium block transition-colors"
                >
                  {STORE_INFO.email.support}
                </a>
                <a
                  href={`mailto:${STORE_INFO.email.inquiries}`}
                  className="text-stone-500 text-xs hover:text-burgundy block mt-0.5 transition-colors"
                >
                  Orders: {STORE_INFO.email.inquiries}
                </a>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-white border border-gold-light/60 shadow-xs flex items-start gap-4">
              <div className="w-12 h-12 bg-cream-dark rounded-xl flex items-center justify-center shrink-0 text-burgundy">
                <MapPin className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="font-bold text-burgundy text-sm mb-1">
                  Gift Gallery Studio & Store
                </h4>
                <p className="text-stone-700 text-xs sm:text-sm leading-relaxed">
                  {STORE_INFO.address.fullAddress}
                </p>
                <Link
                  to="/book-appointment"
                  className="inline-flex items-center gap-1.5 mt-3 px-3.5 py-2 rounded-xl bg-burgundy text-white text-xs font-bold hover:bg-burgundy-light transition-colors"
                >
                  <Calendar className="w-3.5 h-3.5 text-gold" />
                  Book an In-Store or Video Appointment
                </Link>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-gold-light/60 rounded-3xl p-6 sm:p-10 shadow-sm space-y-6">
          {submitted ? (
            <div className="py-12 text-center space-y-4">
              <div className="w-16 h-16 bg-cream-dark rounded-full flex items-center justify-center mx-auto text-gold">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-serif font-bold text-burgundy">Message Received</h3>
              <p className="text-sm text-stone-600 max-w-sm mx-auto">
                Thank you for reaching out! A gift concierge specialist will respond within 2–4
                hours.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(false);
                  setForm({ name: '', email: '', phone: '', message: '' });
                }}
                className="btn-primary py-2.5 px-6 text-xs mt-2"
              >
                Send Another Message
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSubmitted(true);
              }}
              className="space-y-4"
            >
              <div>
                <h3 className="text-xl sm:text-2xl font-serif font-bold text-burgundy">
                  Send Us a Message
                </h3>
                <p className="text-xs text-stone-500 mt-1">
                  We typically reply within a few hours during business hours.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                  Your Full Name
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                  placeholder="e.g. Rahul Sharma"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                    Email Address
                  </label>
                  <input
                    required
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                    placeholder="name@example.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                    Phone (Optional)
                  </label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full h-12 bg-cream-dark border border-gold-light rounded-xl px-4 text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy"
                    placeholder="+91 86525 35050"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
                  Message / Inquiry Details
                </label>
                <textarea
                  required
                  rows={4}
                  value={form.message}
                  onChange={(e) => setForm({ ...form, message: e.target.value })}
                  className="w-full bg-cream-dark border border-gold-light rounded-xl p-4 text-sm text-stone-800 outline-none focus:border-burgundy focus:ring-1 focus:ring-burgundy resize-none"
                  placeholder="Tell us about the occasion, gift customization, or your order details..."
                />
              </div>

              <button
                type="submit"
                className="btn-primary w-full h-12 text-sm font-bold flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                Submit Message
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Store Location Showcase */}
      <section className="bg-white rounded-3xl border border-gold-light/80 p-6 sm:p-10 lg:p-12 shadow-md overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-5 space-y-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-gold/15 text-burgundy rounded-full text-xs font-bold uppercase tracking-wider">
                <MapPin className="w-3.5 h-3.5 text-gold" /> In-Store Experience
              </div>
              <h2 className="text-3xl sm:text-4xl font-serif font-black text-burgundy">
                Visit Our Store
              </h2>
              <p className="text-sm text-stone-600 leading-relaxed">
                Explore our handcrafted hampers, engraved crystals, and corporate gift collections
                in person at our Andheri East boutique.
              </p>
            </div>

            <div className="space-y-3 text-sm text-stone-700 bg-cream-dark p-5 rounded-2xl border border-gold-light/50">
              <p className="font-bold text-burgundy">{STORE_INFO.address.line1}</p>
              <p>{STORE_INFO.address.line2}</p>
              <p className="font-bold">
                {STORE_INFO.address.city}, {STORE_INFO.address.state} {STORE_INFO.address.pincode}
              </p>
              <p className="text-xs text-stone-500 pt-1">
                {STORE_INFO.hours.workingDays} • {STORE_INFO.hours.timing}
              </p>
            </div>

            <a
              href={STORE_INFO.googleMaps.directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary inline-flex px-6 py-3 text-xs sm:text-sm"
            >
              Get Google Maps Directions
              <ExternalLink className="w-4 h-4 ml-1" />
            </a>
          </div>

          <div className="lg:col-span-7">
            <div className="aspect-[16/10] rounded-2xl overflow-hidden border border-gold-light shadow-inner bg-cream-dark">
              <iframe
                title="Gift Gallery Location - Andheri East Mumbai"
                src={STORE_INFO.googleMaps.embedUrl}
                className="w-full h-full border-0"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
