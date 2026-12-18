import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, Phone } from 'lucide-react';
import { STORE_INFO } from '../data/storeConfig';

const FAQS = [
  {
    q: 'What payment methods do you accept and is delivery free?',
    a: 'Pay by Cash on Delivery or UPI. Delivery is free across India on all orders. For UPI, pay the exact order amount and enter the UTR (transaction reference) number to complete your order.',
  },
  {
    q: 'Do you provide complimentary gift wrapping and personalized cards?',
    a: 'Yes! Complimentary signature gift wrapping is included free on all orders above ₹1,999. For every gift order, you can also attach a custom message card written in elegant calligraphy.',
  },
  {
    q: 'How can I customize engraved or personalized gifts?',
    a: `You can specify custom names, anniversary dates, or message requests right on the product page or via WhatsApp concierge (${STORE_INFO.phone.display}). You can also email ${STORE_INFO.email.support}.`,
  },
  {
    q: 'How long does shipping take across India?',
    a: 'Standard delivery takes 2–4 business days across metro cities and 3–5 business days for other regions across India. Personalized artisanal items may take an additional 1–2 days for precision engraving and custom crafting.',
  },
  {
    q: 'Do you offer international shipping?',
    a: 'Currently, we specialize in express delivery across India. International gifting will be launched soon!',
  },
  {
    q: 'Can I cancel or modify my gift order?',
    a: `Orders can be cancelled or modified within 2 hours of placement by calling us at ${STORE_INFO.phone.display} or messaging on WhatsApp. Personalized custom items cannot be cancelled once crafting has commenced.`,
  },
  {
    q: 'How can I track my order?',
    a: "You can track your order at any time using our 'Track Order' page with your Order ID and Email address, or contact us on WhatsApp for live status updates.",
  },
];

export const FAQPage: React.FC = () => {
  useEffect(() => {
    const scriptId = 'faq-jsonld';
    const existing = document.head.querySelector<HTMLScriptElement>(`script#${scriptId}`);
    const script = existing || document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQS.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a,
        },
      })),
    });
    if (!existing) {
      document.head.appendChild(script);
    }

    return () => {
      const tag = document.head.querySelector<HTMLScriptElement>(`script#${scriptId}`);
      if (tag) tag.remove();
    };
  }, []);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 lg:py-16 space-y-8 sm:space-y-12">
      <div className="text-center space-y-3">
        <span className="text-xs font-bold uppercase tracking-wider text-gold">Help Center</span>
        <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-black text-burgundy">
          Frequently Asked Questions
        </h1>
        <p className="text-sm sm:text-base text-stone-600 max-w-xl mx-auto">
          Find answers to common questions about our gifting collections, custom orders, delivery,
          and store visits.
        </p>
      </div>

      <div className="space-y-4 sm:space-y-6">
        {FAQS.map((item, idx) => (
          <div
            key={idx}
            className="space-y-2 bg-white p-5 sm:p-8 rounded-2xl sm:rounded-3xl border border-gold-light/60 shadow-xs"
          >
            <h3 className="text-base sm:text-xl font-bold text-burgundy">{item.q}</h3>
            <p className="text-stone-700 text-xs sm:text-base leading-relaxed">{item.a}</p>
          </div>
        ))}
      </div>

      <div className="bg-cream-dark border border-gold-light rounded-3xl p-6 sm:p-8 text-center space-y-4">
        <h3 className="text-xl font-serif font-bold text-burgundy">Still Have Questions?</h3>
        <p className="text-sm text-stone-600 max-w-md mx-auto">
          Our gifting stylists in Andheri East, Mumbai are ready to assist you via call or WhatsApp.
        </p>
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
            WhatsApp Chat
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
