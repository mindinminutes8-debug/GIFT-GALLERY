import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  classifyCustomerSegments,
  computeCartFingerprint,
  daysUntilNextMonthDay,
  evaluateEligibleOffers,
  matchesMonthDay,
  normalizePhoneE164,
  signOfferQuote,
  validateDateOfBirth,
  validateMarketingCopy,
  verifyMetaWebhookSignature,
  verifyOfferQuote,
  type PersonalizedOfferRecord,
} from '../server/marketingEngine';
import { calculateOrderTotal } from '../src/utils/loyalty';

const now = new Date('2026-11-05T03:30:00.000Z'); // 2026-11-05 09:00 AM IST

// 1. DOB validation & future date rejection
assert.equal(validateDateOfBirth('', now).valid, false, 'Empty DOB must fail');
assert.equal(validateDateOfBirth('2027-01-01', now).valid, false, 'Future DOB must fail');
assert.equal(validateDateOfBirth('2026-11-06', now).valid, false, 'Tomorrow IST DOB must fail');
assert.equal(validateDateOfBirth('1994-05-18', now).valid, true, 'Past DOB must pass');

// 2. Birthday, Anniversary & Leap-Year Detection
assert.equal(matchesMonthDay('1992-11-08', 11, 8, 2026), true, 'Exact birthday match');
assert.equal(matchesMonthDay('1996-02-29', 2, 28, 2026), true, 'Feb 29 celebrated on Feb 28 in non-leap year');
assert.equal(matchesMonthDay('1996-02-29', 2, 29, 2028), true, 'Feb 29 celebrated on Feb 29 in leap year');
assert.equal(daysUntilNextMonthDay('1992-11-08', now), 3, '3 days before birthday in IST');

// 3. Phone E.164 normalization
assert.equal(normalizePhoneE164('9876543210'), '919876543210');
assert.equal(normalizePhoneE164('+91 98765-43210'), '919876543210');
assert.equal(normalizePhoneE164('12345'), null);

// 4. Strict No-Discount-Leak Marketing Copy Guard
assert.equal(
  validateMarketingCopy(
    'Warm birthday wishes from Gift Gallery! A special surprise is waiting for you at checkout.'
  ).valid,
  true,
  'Clean surprise copy must pass'
);
assert.equal(validateMarketingCopy('Enjoy 15% off on your birthday!').valid, false, 'Must block %');
assert.equal(validateMarketingCopy('Get ₹500 off today at Gift Gallery!').valid, false, 'Must block ₹');
assert.equal(validateMarketingCopy('Save Rs. 250 on gifts this Diwali!').valid, false, 'Must block Rs.');
assert.equal(validateMarketingCopy('Flat 200 discount unlocked!').valid, false, 'Must block flat numeric');

// 5. 9-Segment Customer Classification
const vipInactive = classifyCustomerSegments(
  {
    id: 'c1',
    date_of_birth: '1990-11-10',
    wedding_anniversary: '2018-11-12',
    whatsapp_marketing_consent: true,
    total_orders_cached: 6,
    total_spend_cached: 18500,
    last_purchase_at: '2026-06-01T00:00:00Z',
    created_at: '2025-01-01T00:00:00Z',
  },
  now
);
assert.ok(vipInactive.includes('regular_customers'));
assert.ok(vipInactive.includes('high_value_customers'));
assert.ok(vipInactive.includes('inactive_90d_customers'));
assert.ok(vipInactive.includes('upcoming_birthdays'));
assert.ok(vipInactive.includes('upcoming_anniversaries'));
assert.ok(vipInactive.includes('festival_campaign_customers'));

const newUnconsented = classifyCustomerSegments(
  {
    id: 'c2',
    date_of_birth: '1998-03-15',
    whatsapp_marketing_consent: false,
    total_orders_cached: 0,
    total_spend_cached: 0,
    created_at: '2026-10-25T00:00:00Z',
  },
  now
);
assert.ok(newUnconsented.includes('new_customers'));
assert.ok(newUnconsented.includes('never_purchased_customers'));
assert.ok(!newUnconsented.includes('festival_campaign_customers'));

// 6. Server-Authoritative Discount Engine
const cart = [
  { id: 'p1', categorySlug: 'gift-hampers', price: 2000, quantity: 1 },
  { id: 'p2', categorySlug: 'home-decor', price: 1000, quantity: 1 },
];

const activePctOffer: PersonalizedOfferRecord = {
  id: 'offer-1',
  customer_id: 'c1',
  occasion_name: 'Customer Birthday',
  internal_discount_type: 'percentage',
  internal_discount_value: 20,
  min_order_amount: 1000,
  max_discount_amount: 500,
  eligible_category_slugs: [],
  eligible_product_ids: [],
  allow_stacking: false,
  priority: 10,
  valid_from: '2026-11-01T00:00:00Z',
  valid_until: '2026-11-15T00:00:00Z',
  max_redemptions: 1,
  redemption_count: 0,
  status: 'active',
};

const fixedOffer: PersonalizedOfferRecord = {
  ...activePctOffer,
  id: 'offer-2',
  occasion_name: 'Diwali Surprise',
  internal_discount_type: 'fixed',
  internal_discount_value: 300,
  max_discount_amount: null,
  allow_stacking: true,
  priority: 50,
};

const expiredOffer: PersonalizedOfferRecord = {
  ...activePctOffer,
  id: 'offer-expired',
  valid_until: '2026-11-01T00:00:00Z',
};

const exhaustedOffer: PersonalizedOfferRecord = {
  ...activePctOffer,
  id: 'offer-used',
  redemption_count: 1,
  max_redemptions: 1,
};

// Highest discount wins (20% of 3000 = 600 capped at 500 vs fixed 300)
const evalBest = evaluateEligibleOffers(
  [activePctOffer, fixedOffer, expiredOffer, exhaustedOffer],
  cart,
  { default_priority_mode: 'highest_discount', stacking_enabled_globally: false },
  now
);
assert.equal(evalBest.applied, true);
assert.equal(evalBest.badgeText, '🎁 Special Occasion Surprise Applied!');
assert.equal(evalBest.discountAmount, 500);
assert.equal(evalBest.finalPayableAmount, 2500);
assert.equal(evalBest.primaryOfferId, 'offer-1');
assert.deepEqual(evalBest.appliedOfferIds, ['offer-1']);

// Explicit priority wins (priority 50 > priority 10)
const evalPriority = evaluateEligibleOffers(
  [activePctOffer, fixedOffer],
  cart,
  { default_priority_mode: 'explicit_priority', stacking_enabled_globally: false },
  now
);
assert.equal(evalPriority.primaryOfferId, 'offer-2');
assert.equal(evalPriority.discountAmount, 300);

// Stacking disabled prevents combining; stacking enabled combines stackable offers only
const stackablePct: PersonalizedOfferRecord = { ...activePctOffer, id: 'offer-stack-1', allow_stacking: true };
const evalStacked = evaluateEligibleOffers(
  [stackablePct, fixedOffer],
  cart,
  { default_priority_mode: 'highest_discount', stacking_enabled_globally: true },
  now
);
assert.equal(evalStacked.discountAmount, 800);
assert.deepEqual(evalStacked.appliedOfferIds, ['offer-stack-1', 'offer-2']);

// Expired & exhausted offers rejected
const evalNone = evaluateEligibleOffers([expiredOffer, exhaustedOffer], cart, undefined, now);
assert.equal(evalNone.applied, false);
assert.equal(evalNone.discountAmount, 0);

// Category-scoped offer applies only to matching category items
const catOffer: PersonalizedOfferRecord = {
  ...activePctOffer,
  id: 'offer-cat',
  eligible_category_slugs: ['home-decor'],
  internal_discount_value: 10,
  max_discount_amount: null,
};
const evalCat = evaluateEligibleOffers([catOffer], cart, undefined, now);
assert.equal(evalCat.discountAmount, 100); // 10% of 1000 only

// 7. Signed Quote Tamper Protection
const cartHash = computeCartFingerprint(cart);
const token = signOfferQuote({
  uid: 'fb-user-1',
  customerId: 'c1',
  offerIds: ['offer-1'],
  primaryOfferId: 'offer-1',
  cartSubtotal: 3000,
  discountAmount: 500,
  finalPayableAmount: 2500,
  cartHash,
  exp: Date.now() + 60_000,
});
assert.ok(verifyOfferQuote(token), 'Valid signed quote must verify');
assert.equal(verifyOfferQuote(token + 'tampered'), null, 'Tampered quote must be rejected');

// 8. Meta Webhook HMAC-SHA256 Verification
const rawWebhook = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [] }));
const testSecret = 'test_meta_app_secret';
const validSig = 'sha256=' + crypto.createHmac('sha256', testSecret).update(rawWebhook).digest('hex');
assert.equal(verifyMetaWebhookSignature(rawWebhook, validSig, testSecret), true);
assert.equal(verifyMetaWebhookSignature(rawWebhook, 'sha256=deadbeef', testSecret), false);

// 9. Loyalty & Admin Order Total calculation includes occasionDiscount
assert.equal(
  calculateOrderTotal({
    items: [
      { price: 2000, quantity: 1 },
      { price: 1000, quantity: 1 },
    ],
    pointsDiscount: 100,
    occasionDiscount: 500,
  }),
  2400
);

console.log('✅ All 9 Smart Occasion Marketing verification suites passed!');
