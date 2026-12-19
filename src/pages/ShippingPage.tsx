import React from 'react';
import { MapPin, MessageCircle, Phone, Sparkles, Truck } from 'lucide-react';
import { STORE_INFO } from '../data/storeConfig';
import { useShippingConfig } from '../services/shippingService';

export const ShippingPage: React.FC = () => {
  const { settings: shippingSettings } = useShippingConfig();

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 lg:py-16 space-y-8 sm:space-y-12">
      <div className="text-center space-y-3">
        <span className="text-xs font-bold uppercase tracking-wider text-gold">
          Delivery & Exchanges
        </span>
        <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-black text-burgundy">
          Shipping & Returns
        </h1>
        <p className="text-sm sm:text-base text-stone-600 max-w-xl mx-auto">
          Fast, secured pan-India delivery dispatched from our studio in Andheri East, Mumbai.
        </p>
      </div>

      <section className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light/60 p-5 sm:p-10 shadow-xs space-y-4">
        <div className="flex items-center gap-3 text-burgundy">
          <Truck className="w-6 h-6 text-gold" />
          <h2 className="text-2xl font-serif font-bold">Delivery Timelines</h2>
        </div>
        <p className="text-stone-700 leading-relaxed text-sm sm:text-base">
          All orders are meticulously handcrafted and packed at our studio located in{' '}
          <strong>Andheri East, Mumbai</strong>, and dispatched via verified courier partners across
          India.
        </p>
        <ul className="list-disc pl-5 space-y-2 text-stone-700 text-sm sm:text-base">
          <li>
            <strong>Mumbai &amp; MMR Local:</strong> {shippingSettings.zone1Timeline} (express local
            dispatch available for select curated gifts).
          </li>
          <li>
            <strong>Maharashtra &amp; Metro Cities (Delhi NCR, Bengaluru, Hyderabad, Chennai, Kolkata, Pune):</strong>{' '}
            {shippingSettings.zone2Timeline}.
          </li>
          <li>
            <strong>Rest of India:</strong> {shippingSettings.zone3Timeline} with live end-to-end
            shipment tracking.
          </li>
          <li>
            <strong>Payment &amp; Delivery Charges:</strong> Pay the exact order amount by UPI,
            then enter the UTR (transaction reference number) to complete your order. Delivery is
            free.
          </li>
          <li>
            <strong>Complimentary Gift Wrapping:</strong> Every order is carefully wrapped with
            signature presentation and a personalized gift note at no extra cost.
          </li>
        </ul>
      </section>

      <section className="bg-white rounded-3xl border border-gold-light/60 p-6 sm:p-10 shadow-xs space-y-4">
        <div className="flex items-center gap-3 text-burgundy">
          <Sparkles className="w-6 h-6 text-gold" />
          <h2 className="text-2xl font-serif font-bold">Returns & Claims</h2>
        </div>
        <p className="text-stone-700 leading-relaxed text-sm sm:text-base">
          Due to the personalized and artisanal nature of our gifts, custom products cannot be
          returned unless received in a damaged or defective condition.
        </p>
        <ul className="list-disc pl-5 space-y-2 text-stone-700 text-sm sm:text-base">
          <li>
            <strong>Transit Damage Protection:</strong> Please inspect your parcel upon arrival. If
            an item arrives damaged, notify us within 48 hours of delivery.
          </li>
          <li>
            <strong>How to Claim:</strong> Share a photo or unboxing video with our concierge via
            WhatsApp at{' '}
            <a
              href={STORE_INFO.socialLinks.whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-green-700 underline"
            >
              {STORE_INFO.phone.display}
            </a>{' '}
            or call{' '}
            <a href={STORE_INFO.phone.tel} className="font-bold text-burgundy underline">
              {STORE_INFO.phone.display}
            </a>
            .
          </li>
          <li>
            <strong>Replacement / Refund:</strong> Once verified, a replacement will be dispatched
            immediately, or a full refund issued within 5–7 business days to your original UPI
            payment method.
          </li>
        </ul>
      </section>

      <section className="bg-cream-dark rounded-3xl border border-gold-light p-6 sm:p-8 space-y-4 text-center">
        <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center mx-auto text-burgundy shadow-xs">
          <MapPin className="w-6 h-6 text-gold" />
        </div>
        <h3 className="text-xl font-serif font-bold text-burgundy">Studio Dispatch Address</h3>
        <p className="text-stone-700 text-sm max-w-lg mx-auto font-medium">
          {STORE_INFO.address.fullAddress}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a
            href={STORE_INFO.phone.tel}
            className="px-5 py-2.5 bg-burgundy hover:bg-burgundy-light text-white rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors"
          >
            <Phone className="w-4 h-4 text-gold" />
            {STORE_INFO.phone.display}
          </a>
          <a
            href={STORE_INFO.socialLinks.whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            className="px-5 py-2.5 bg-[#25D366] hover:bg-[#1ebd5b] text-white rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors"
          >
            <MessageCircle className="w-4 h-4 fill-current" />
            WhatsApp Support
          </a>
        </div>
      </section>
    </div>
  );
};
