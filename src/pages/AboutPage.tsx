import React from 'react';
import { Link } from 'react-router-dom';
import { Award, Heart, MapPin, MessageCircle, Phone, Sparkles } from 'lucide-react';
import { STORE_INFO } from '../data/storeConfig';

export const AboutPage: React.FC = () => {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 lg:py-16 space-y-10 sm:space-y-14">
      <div className="text-center space-y-3">
        <span className="text-xs font-bold uppercase tracking-wider text-gold">
          Our Story & Heritage
        </span>
        <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-black text-burgundy">
          About Gift Gallery
        </h1>
        <p className="text-sm sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed">
          Founded on a simple belief: that the act of giving should be as exquisite and meaningful
          as the gift itself.
        </p>
      </div>

      <div className="aspect-video rounded-2xl sm:rounded-3xl overflow-hidden shadow-lg border border-gold-light/60">
        <img
          src="/assets/images/luxury_wrapped_gifts_1794082410574.jpg"
          alt="Gift Gallery Studio in Mumbai"
          className="w-full h-full object-cover"
          referrerPolicy="no-referrer"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="p-6 rounded-2xl bg-white border border-gold-light/60 text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 bg-cream-dark rounded-xl flex items-center justify-center mx-auto text-gold">
            <Sparkles className="w-6 h-6" />
          </div>
          <h3 className="font-serif font-bold text-lg text-burgundy">Artisanal Curation</h3>
          <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
            Each hamper and keepsake is hand-assembled by skilled artisans, combining luxury
            aesthetics with heartfelt warmth.
          </p>
        </div>

        <div className="p-6 rounded-2xl bg-white border border-gold-light/60 text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 bg-cream-dark rounded-xl flex items-center justify-center mx-auto text-gold">
            <Heart className="w-6 h-6" />
          </div>
          <h3 className="font-serif font-bold text-lg text-burgundy">Personalized Precision</h3>
          <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
            From custom name engravings to photo memory frames, every detail is crafted to reflect
            your unique emotional bond.
          </p>
        </div>

        <div className="p-6 rounded-2xl bg-white border border-gold-light/60 text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 bg-cream-dark rounded-xl flex items-center justify-center mx-auto text-gold">
            <Award className="w-6 h-6" />
          </div>
          <h3 className="font-serif font-bold text-lg text-burgundy">Pan-India Reach</h3>
          <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
            Headquartered in Andheri East, Mumbai, delivering joyous surprises across every pincode
            in India.
          </p>
        </div>
      </div>

      <div className="bg-cream-dark border border-gold-light rounded-3xl p-6 sm:p-10 space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-white rounded-full text-xs font-bold uppercase tracking-wider text-burgundy shadow-xs">
            <MapPin className="w-3.5 h-3.5 text-gold" /> Physical Store & Studio
          </div>
          <h2 className="text-2xl sm:text-3xl font-serif font-bold text-burgundy">
            Visit Us in Mumbai
          </h2>
          <p className="text-sm text-stone-700 max-w-lg mx-auto font-medium">
            {STORE_INFO.address.fullAddress}
          </p>
          <p className="text-xs text-stone-500">
            Open {STORE_INFO.hours.workingDays} • {STORE_INFO.hours.timing}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a
            href={STORE_INFO.phone.tel}
            className="px-5 py-2.5 bg-burgundy hover:bg-burgundy-light text-white rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors"
          >
            <Phone className="w-4 h-4 text-gold" />
            Call: {STORE_INFO.phone.display}
          </a>
          <a
            href={STORE_INFO.socialLinks.whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            className="px-5 py-2.5 bg-[#25D366] hover:bg-[#1ebd5b] text-white rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors"
          >
            <MessageCircle className="w-4 h-4 fill-current" />
            WhatsApp Concierge
          </a>
          <Link
            to="/contact"
            className="px-5 py-2.5 bg-white border border-gold-light hover:bg-cream text-burgundy rounded-xl text-xs sm:text-sm font-bold transition-colors"
          >
            Store Directions
          </Link>
        </div>
      </div>
    </div>
  );
};
