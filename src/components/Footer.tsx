import React from 'react';
import { Link } from 'react-router-dom';
import { Clock, Mail, MapPin, Phone, ShieldCheck, Tag } from 'lucide-react';
import { BUDGET_FILTERS, CATEGORIES, STORE_INFO } from '../data/storeConfig';

const WhatsAppIcon = () => (
  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
    <path d="M12.031 0C5.397 0 .018 5.38.018 12.015c0 2.115.553 4.181 1.604 6.002L0 24l6.155-1.614c1.765.962 3.754 1.47 5.867 1.47 6.634 0 12.014-5.38 12.014-12.015S18.665 0 12.031 0zm.009 21.841c-1.802 0-3.568-.484-5.111-1.399l-.367-.218-3.799.996 1.015-3.704-.239-.38c-1.007-1.604-1.539-3.468-1.539-5.384 0-5.433 4.421-9.854 9.857-9.854 5.436 0 9.856 4.421 9.856 9.854 0 5.435-4.42 9.855-9.856 9.855zm5.399-7.375c-.296-.148-1.751-.864-2.023-.963-.272-.099-.47-.148-.667.148-.198.297-.766.963-.939 1.161-.173.198-.346.222-.642.074-.297-.148-1.254-.462-2.389-1.474-.883-.787-1.48-1.759-1.653-2.056-.173-.297-.018-.458.13-.605.134-.133.297-.346.445-.519.148-.173.198-.297.297-.494.099-.198.05-.371-.025-.519-.074-.148-.667-1.608-.914-2.202-.241-.578-.486-.5-.667-.509-.173-.008-.371-.01-.569-.01-.198 0-.519.074-.791.371-.272.297-1.04 1.015-1.04 2.474s1.065 2.87 1.213 3.068c.148.198 2.096 3.2 5.077 4.487.709.306 1.263.489 1.694.626.712.227 1.36.195 1.872.118.571-.085 1.751-.716 1.998-1.408.247-.692.247-1.285.173-1.408-.074-.123-.272-.198-.568-.346z" />
  </svg>
);

export const Footer: React.FC = () => {
  return (
    <footer className="bg-burgundy text-white pt-10 pb-8 md:pt-16 md:pb-10 border-t border-gold-light/20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 md:gap-12 mb-10 md:mb-14">
          <div className="space-y-4">
            <Link to="/" className="text-2xl font-serif font-black tracking-tight text-white block">
              {STORE_INFO.storeName}
            </Link>
            <p className="text-white/75 text-xs sm:text-sm leading-relaxed">
              {STORE_INFO.aboutText}
            </p>
            <div className="pt-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gold block mb-2.5">
                Connect With Us
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={STORE_INFO.socialLinks.whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-3.5 h-9 rounded-full bg-white/10 hover:bg-gold hover:text-burgundy text-white text-xs font-bold transition-all border border-white/10"
                  aria-label="WhatsApp"
                >
                  <WhatsAppIcon />
                  <span>Chat on WhatsApp</span>
                </a>
              </div>
            </div>
          </div>

          <div className="space-y-3.5">
            <h4 className="text-xs font-black uppercase tracking-[0.2em] text-gold">Shop</h4>
            <ul className="space-y-2 text-xs sm:text-sm font-medium">
              {CATEGORIES.slice(0, 6).map((cat) => (
                <li key={cat.slug}>
                  <Link
                    to={`/category/${cat.slug}`}
                    className="text-white/75 hover:text-gold transition-colors block py-0.5"
                  >
                    {cat.name}
                  </Link>
                </li>
              ))}
              <li>
                <Link to="/shop" className="text-gold font-bold hover:underline block py-1">
                  All Gifts →
                </Link>
              </li>
            </ul>
            <div className="pt-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gold-light block mb-2">
                Shop by Budget
              </span>
              <div className="flex flex-wrap gap-1.5">
                {BUDGET_FILTERS.map((b) => (
                  <Link
                    key={b.slug}
                    to={`/shop?maxPrice=${b.maxPrice}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/10 hover:bg-gold hover:text-burgundy text-xs font-semibold text-white transition-all"
                  >
                    <Tag className="w-3 h-3 text-gold" />
                    {b.name}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-3.5">
            <h4 className="text-xs font-black uppercase tracking-[0.2em] text-gold">
              Customer Service
            </h4>
            <ul className="space-y-2 text-xs sm:text-sm font-medium">
              <li>
                <Link
                  to="/book-appointment"
                  className="text-gold font-bold hover:underline block py-0.5"
                >
                  Book an Appointment
                </Link>
              </li>
              <li>
                <Link
                  to="/gift-studio"
                  className="text-gold font-bold hover:underline block py-0.5"
                >
                  AI Gift Concierge
                </Link>
              </li>
              <li>
                <Link
                  to="/track-order"
                  className="text-white/75 hover:text-gold transition-colors block py-0.5"
                >
                  Track Order
                </Link>
              </li>
              <li>
                <Link
                  to="/shipping"
                  className="text-white/75 hover:text-gold transition-colors block py-0.5"
                >
                  Shipping &amp; Returns
                </Link>
              </li>
              <li>
                <Link
                  to="/faq"
                  className="text-white/75 hover:text-gold transition-colors block py-0.5"
                >
                  FAQs
                </Link>
              </li>
              <li>
                <Link
                  to="/contact"
                  className="text-white/75 hover:text-gold transition-colors block py-0.5"
                >
                  Contact Us
                </Link>
              </li>
              <li>
                <Link
                  to="/about"
                  className="text-white/75 hover:text-gold transition-colors block py-0.5"
                >
                  About Us
                </Link>
              </li>
              <li>
                <Link
                  to="/privacy-policy"
                  className="text-white/75 hover:text-gold transition-colors block py-0.5"
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link
                  to="/terms-and-conditions"
                  className="text-white/75 hover:text-gold transition-colors block py-0.5"
                >
                  Terms &amp; Conditions
                </Link>
              </li>
              <li>
                <Link
                  to="/refund-policy"
                  className="text-white/75 hover:text-gold transition-colors block py-0.5"
                >
                  Refund Policy
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3.5">
            <h4 className="text-xs font-black uppercase tracking-[0.2em] text-gold">
              Contact Us
            </h4>
            <div className="space-y-3 text-xs sm:text-sm text-white/80">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                <span className="leading-relaxed">{STORE_INFO.address.fullAddress}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-gold shrink-0" />
                <a
                  href={STORE_INFO.phone.tel}
                  className="text-white hover:text-gold font-sans font-bold text-sm tracking-wide tabular-nums transition-colors"
                >
                  {STORE_INFO.phone.display}
                </a>
              </div>
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-gold shrink-0" />
                <a href={`mailto:${STORE_INFO.email.support}`} className="hover:text-gold">
                  {STORE_INFO.email.support}
                </a>
              </div>
              <div className="flex items-start gap-2.5 pt-1">
                <Clock className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                <div className="text-xs text-white/70">
                  <p className="font-semibold text-white/90">{STORE_INFO.hours.workingDays}</p>
                  <p>{STORE_INFO.hours.timing}</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-8 border-t border-white/10 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-white/60 mr-1">
              Accepted Payments:
            </span>
            <div
              className="h-8 px-2.5 bg-white rounded-md flex items-center justify-center font-bold text-xs text-[#0f723a] border border-white/20 shadow-xs"
              title="Unified Payments Interface (UPI)"
            >
              <span className="font-mono tracking-tighter font-black text-xs text-[#2e3192]">U</span>
              <span className="font-mono tracking-tighter font-black text-xs text-[#00a859]">P</span>
              <span className="font-mono tracking-tighter font-black text-xs text-[#f37023]">I</span>
            </div>
            <div
              className="h-8 px-3 bg-white rounded-md flex items-center justify-center shadow-xs"
              title="Visa"
            >
              <span className="font-serif italic font-black text-sm text-[#1A1F71] tracking-tight">
                VISA
              </span>
            </div>
            <div
              className="h-8 px-3 bg-white rounded-md flex items-center justify-center gap-1 shadow-xs"
              title="Mastercard"
            >
              <div className="w-4 h-4 rounded-full bg-[#EB001B] opacity-90 -mr-2" />
              <div className="w-4 h-4 rounded-full bg-[#F79E1B] opacity-90" />
            </div>
            <div
              className="h-8 px-2.5 bg-white rounded-md flex items-center justify-center shadow-xs"
              title="RuPay"
            >
              <span className="font-bold text-xs text-[#0066B2] tracking-tighter font-sans">
                Ru
              </span>
              <span className="font-bold text-xs text-[#FF6600] tracking-tighter font-sans">
                Pay
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-gold font-semibold">
            <ShieldCheck className="w-4 h-4" />
            <span>256-Bit Encrypted Secure Checkout</span>
          </div>
        </div>

        <div className="pt-6 mt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-white/50">
          <p>© 2026 {STORE_INFO.storeName} Pvt Ltd. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <Link to="/privacy-policy" className="hover:text-gold transition-colors">
              Privacy Policy
            </Link>
            <span>•</span>
            <Link to="/terms-and-conditions" className="hover:text-gold transition-colors">
              Terms of Service
            </Link>
            <span>•</span>
            <Link to="/refund-policy" className="hover:text-gold transition-colors">
              Refund Policy
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
};
