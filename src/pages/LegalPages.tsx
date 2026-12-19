import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { STORE_INFO } from '../data/storeConfig';
import { useShippingConfig } from '../services/shippingService';

type LegalTab = 'privacy' | 'terms' | 'refund' | 'shipping';

function resolveTab(pathname: string): LegalTab {
  const lower = pathname.toLowerCase();
  if (lower.includes('terms')) return 'terms';
  if (lower.includes('refund')) return 'refund';
  if (lower.includes('shipping')) return 'shipping';
  return 'privacy';
}

export const LegalPages: React.FC = () => {
  const location = useLocation();
  const { settings: shippingSettings } = useShippingConfig();
  const [activeTab, setActiveTab] = useState<LegalTab>(() => resolveTab(location.pathname));

  useEffect(() => {
    setActiveTab(resolveTab(location.pathname));
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-cream py-10 sm:py-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="text-center space-y-2">
          <span className="text-xs font-bold uppercase tracking-widest text-gold">
            Store Policies
          </span>
          <h1 className="text-3xl sm:text-4xl font-serif font-black text-burgundy">
            Legal & Policies
          </h1>
        </div>

        <div className="flex flex-wrap justify-center gap-2">
          {[
            { id: 'privacy' as const, label: 'Privacy Policy' },
            { id: 'terms' as const, label: 'Terms & Conditions' },
            { id: 'refund' as const, label: 'Refund Policy' },
            { id: 'shipping' as const, label: 'Shipping & Delivery' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                activeTab === tab.id
                  ? 'bg-burgundy text-white shadow-sm'
                  : 'bg-white border border-gold-light text-stone-700 hover:bg-cream-dark'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="bg-white rounded-3xl border border-gold-light/70 p-6 sm:p-10 shadow-xs text-sm sm:text-base text-stone-700 leading-relaxed">
          {activeTab === 'privacy' && (
            <div className="space-y-6">
              <h2 className="text-2xl font-serif font-black text-burgundy">Privacy Policy</h2>
              <p>
                {STORE_INFO.storeName} respects your privacy and is committed to protecting your
                personal information when you use our website.
              </p>
              <h3 className="text-lg font-serif font-bold text-burgundy pt-2">
                1. Information We Collect
              </h3>
              <p>
                When you browse our catalog or place an order, we may collect the recipient's name,
                delivery address, contact email, and phone number to fulfill and track your order.
                Pay the exact order amount by UPI, then enter the UTR (transaction reference number)
                to complete your order. Delivery is free. We collect your UTR transaction reference
                and optional payment screenshot for order verification.
              </p>
              <h3 className="text-lg font-serif font-bold text-burgundy pt-2">
                2. How We Use Your Information
              </h3>
              <ul className="list-disc pl-5 space-y-1.5 text-stone-600">
                <li>Processing, packing, and dispatching your gift orders.</li>
                <li>Sending order tracking notifications and delivery updates.</li>
                <li>Providing customer support regarding customizations or delivery notes.</li>
                <li>Improving our store layout, gift selections, and customer experience.</li>
              </ul>
              <h3 className="text-lg font-serif font-bold text-burgundy pt-2">3. Data Security</h3>
              <p>
                We use industry-standard encryption protocols (SSL/TLS) to protect personal data
                during transit. Only authorized staff members have access to delivery manifests for
                order fulfillment.
              </p>
              <h3 className="text-lg font-serif font-bold text-burgundy pt-2">4. Contacting Us</h3>
              <p>
                If you have questions about your privacy, contact our support team at{' '}
                <a href={`mailto:${STORE_INFO.email.support}`} className="text-burgundy font-bold underline">
                  {STORE_INFO.email.support}
                </a>{' '}
                or call{' '}
                <a href={STORE_INFO.phone.tel} className="text-burgundy font-bold underline">
                  {STORE_INFO.phone.display}
                </a>
                .
              </p>
            </div>
          )}

          {activeTab === 'terms' && (
            <div className="space-y-6">
              <h2 className="text-2xl font-serif font-black text-burgundy">
                Terms & Conditions
              </h2>
              <p>
                Welcome to {STORE_INFO.storeName}. By accessing our online store and purchasing our
                handcrafted products, you agree to be bound by the following terms.
              </p>
              <h3 className="text-lg font-serif font-bold text-burgundy pt-2">
                1. Product Pricing & Descriptions
              </h3>
              <p>
                All prices listed are in Indian Rupees (INR) and include applicable taxes. We
                endeavor to display accurate imagery and descriptions for each gift item, hamper, and
                accessory. Minor handcrafted variations may occur, reflecting the unique artisan
                character of our goods.
              </p>
              <h3 className="text-lg font-serif font-bold text-burgundy pt-2">
                2. Personalized Items
              </h3>
              <p>
                Please verify spellings, dates, and personalized text before placing custom orders.
                We cannot accept cancellations or modifications once engraving, printing, or
                embroidery production has commenced.
              </p>
              <h3 className="text-lg font-serif font-bold text-burgundy pt-2">
                3. Intellectual Property
              </h3>
              <p>
                All brand marks, logos, curated hamper concepts, and graphics on this site are the
                property of {STORE_INFO.storeName}.
              </p>
            </div>
          )}

          {activeTab === 'refund' && (
            <div className="space-y-6">
              <h2 className="text-2xl font-serif font-black text-burgundy">
                Refund & Replacement Policy
              </h2>
              <p>
                We take immense pride in the quality and presentation of our gifts. If an item
                arrives damaged or defective, we are here to make it right immediately.
              </p>
              <h3 className="text-lg font-serif font-bold text-burgundy pt-2">
                1. Damaged or Defective Items
              </h3>
              <p>
                Please inspect your package upon arrival. If an item is damaged during transit or
                incorrect, notify us within 48 hours of delivery with a photo of the item and
                packaging via WhatsApp ({STORE_INFO.phone.display}) or email (
                {STORE_INFO.email.support}).
              </p>
              <h3 className="text-lg font-serif font-bold text-burgundy pt-2">
                2. Replacement & Refunds
              </h3>
              <ul className="list-disc pl-5 space-y-1.5 text-stone-600">
                <li>We will dispatch a complimentary replacement immediately upon verification.</li>
                <li>
                  If a replacement is unavailable, a 100% refund will be issued to your original
                  UPI payment method within 5–7 business days.
                </li>
                <li>
                  Pay securely by UPI. Delivery is free on all eligible orders and replacements.
                </li>
                <li>
                  Artisanal gourmet items (chocolates, dry fruits) are covered for transit quality
                  issues reported on delivery day.
                </li>
              </ul>
            </div>
          )}

          {activeTab === 'shipping' && (
            <div className="space-y-6">
              <h2 className="text-2xl font-serif font-black text-burgundy">Shipping & Delivery</h2>
              <p>
                We deliver to over 19,000 pin codes across India with verified express courier
                partners from our studio in Andheri East, Mumbai.
              </p>
              <h3 className="text-lg font-serif font-bold text-burgundy pt-2">
                1. Delivery Timelines
              </h3>
              <ul className="list-disc pl-5 space-y-1.5 text-stone-600">
                <li>
                  <strong>Mumbai & MMR Local:</strong> {shippingSettings.zone1Timeline}.
                </li>
                <li>
                  <strong>Maharashtra & Metro Cities:</strong> {shippingSettings.zone2Timeline}.
                </li>
                <li>
                  <strong>Rest of India:</strong> {shippingSettings.zone3Timeline}.
                </li>
                <li>
                  <strong>Payment &amp; Delivery Charges:</strong> Pay the exact order amount by UPI,
                  then enter the UTR (transaction reference number) to complete your order. Delivery
                  is free.
                </li>
                <li>
                  <strong>Personalized Gifts:</strong> Additional 1 to 2 business days for crafting.
                </li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
