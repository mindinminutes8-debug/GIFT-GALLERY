import crypto from 'crypto';

export const IST_TIMEZONE = 'Asia/Kolkata';

export const VALID_SEGMENTS = [
  'all_consented',
  'new_customers',
  'returning_customers',
  'regular_customers',
  'high_value_customers',
  'inactive_90d_customers',
  'never_purchased_customers',
  'upcoming_birthdays',
  'upcoming_anniversaries',
  'festival_campaign_customers',
] as const;

export type CustomerSegment = (typeof VALID_SEGMENTS)[number];

export interface IstDateParts {
  year: number;
  month: number;
  day: number;
  isoDate: string;
}

export function getIstDateParts(date: Date = new Date()): IstDateParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const isoDate = formatter.format(date);
  const [year, month, day] = isoDate.split('-').map(Number);
  return { year, month, day, isoDate };
}

export function addDaysIst(baseDate: Date, offsetDays: number): IstDateParts {
  const shifted = new Date(baseDate.getTime() + offsetDays * 24 * 60 * 60 * 1000);
  return getIstDateParts(shifted);
}

const ISO_DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isValidCalendarDate(dateStr: string): boolean {
  if (!ISO_DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validateDateOfBirth(
  dobStr: string | null | undefined,
  now: Date = new Date()
): { valid: boolean; error?: string; normalized?: string } {
  const cleaned = String(dobStr || '').trim();
  if (!cleaned) {
    return { valid: false, error: 'Date of Birth is mandatory.' };
  }
  if (!isValidCalendarDate(cleaned)) {
    return { valid: false, error: 'Please enter a valid Date of Birth (YYYY-MM-DD).' };
  }
  const year = Number(cleaned.slice(0, 4));
  if (year < 1900) {
    return { valid: false, error: 'Please enter a realistic Date of Birth.' };
  }
  const todayIst = getIstDateParts(now).isoDate;
  if (cleaned > todayIst) {
    return { valid: false, error: 'Date of Birth cannot be in the future.' };
  }
  return { valid: true, normalized: cleaned };
}

export function validateOptionalDate(
  dateStr: string | null | undefined,
  { allowFuture = true, label = 'Date' }: { allowFuture?: boolean; label?: string } = {},
  now: Date = new Date()
): { valid: boolean; error?: string; normalized: string | null } {
  const cleaned = String(dateStr || '').trim();
  if (!cleaned) return { valid: true, normalized: null };
  if (!isValidCalendarDate(cleaned)) {
    return { valid: false, error: `${label} must be a valid date (YYYY-MM-DD).`, normalized: null };
  }
  if (!allowFuture) {
    const todayIst = getIstDateParts(now).isoDate;
    if (cleaned > todayIst) {
      return { valid: false, error: `${label} cannot be in the future.`, normalized: null };
    }
  }
  return { valid: true, normalized: cleaned };
}

export function normalizePhoneE164(raw: string | null | undefined): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export function matchesMonthDay(
  dateStr: string | null | undefined,
  targetMonth: number,
  targetDay: number,
  targetYear: number
): boolean {
  if (!dateStr) return false;
  const parts = String(dateStr).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return false;
  const [, month, day] = parts;
  if (month === targetMonth && day === targetDay) return true;
  // Celebrate Feb 29 birthdays/anniversaries on Feb 28 in non-leap years
  const isLeap = (targetYear % 4 === 0 && targetYear % 100 !== 0) || targetYear % 400 === 0;
  if (!isLeap && month === 2 && day === 29 && targetMonth === 2 && targetDay === 28) {
    return true;
  }
  return false;
}

export function daysUntilNextMonthDay(
  dateStr: string | null | undefined,
  now: Date = new Date()
): number | null {
  if (!dateStr) return null;
  const parts = String(dateStr).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [, month, day] = parts;
  const today = getIstDateParts(now);
  const todayUtc = Date.UTC(today.year, today.month - 1, today.day);

  const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const resolveDay = (y: number) => (month === 2 && day === 29 && !isLeap(y) ? 28 : day);

  let targetUtc = Date.UTC(today.year, month - 1, resolveDay(today.year));
  if (targetUtc < todayUtc) {
    targetUtc = Date.UTC(today.year + 1, month - 1, resolveDay(today.year + 1));
  }
  return Math.round((targetUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

// ============================================================================
// STRICT MARKETING MESSAGE RULE:
// Never reveal discount %, rupee amount, rate, or calculation in WhatsApp /
// promotional copy or banners.
// ============================================================================
const FORBIDDEN_DISCOUNT_RULES: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\d+\s*%/i, reason: 'Percentage discount values (e.g., 10%) are forbidden in marketing messages.' },
  { pattern: /(?:₹|rs\.?|inr)\s*\d+/i, reason: 'Currency/rupee discount amounts (e.g., ₹500, Rs 200) are forbidden in marketing messages.' },
  { pattern: /\b\d+\s*(?:rupees?|off|discount)\b/i, reason: 'Numeric discount phrases (e.g., 200 off) are forbidden in marketing messages.' },
  { pattern: /\b(?:flat|upto|up\s+to)\s+\d+/i, reason: 'Numeric promotional discount claims (e.g., flat 20) are forbidden in marketing messages.' },
  { pattern: /\b(?:percent|percentage)\b/i, reason: 'Mentioning percentage rates is forbidden in marketing messages.' },
];

export function validateMarketingCopy(text: string): { valid: boolean; violations: string[] } {
  const cleaned = String(text || '').trim();
  const violations: string[] = [];
  if (cleaned.length < 10) {
    violations.push('Message text must be at least 10 characters.');
  }
  for (const rule of FORBIDDEN_DISCOUNT_RULES) {
    if (rule.pattern.test(cleaned)) {
      violations.push(rule.reason);
    }
  }
  return { valid: violations.length === 0, violations };
}

// ============================================================================
// CUSTOMER SEGMENTATION ENGINE (9 SEGMENTS)
// ============================================================================
export interface SegmentableCustomer {
  id: string;
  date_of_birth?: string | null;
  wedding_anniversary?: string | null;
  whatsapp_marketing_consent?: boolean;
  total_orders_cached?: number;
  total_spend_cached?: number;
  last_purchase_at?: string | null;
  created_at?: string | null;
}

export function classifyCustomerSegments(
  customer: SegmentableCustomer,
  now: Date = new Date()
): CustomerSegment[] {
  const segments = new Set<CustomerSegment>();
  const ordersCount = Math.max(0, Number(customer.total_orders_cached || 0));
  const totalSpend = Math.max(0, Number(customer.total_spend_cached || 0));

  if (customer.whatsapp_marketing_consent) {
    segments.add('all_consented');
    segments.add('festival_campaign_customers');
  }

  const createdMs = customer.created_at ? new Date(customer.created_at).getTime() : 0;
  const daysSinceSignup = createdMs ? (now.getTime() - createdMs) / (24 * 60 * 60 * 1000) : 999;

  if (ordersCount === 0) {
    segments.add('never_purchased_customers');
  }
  if (ordersCount <= 1 && daysSinceSignup <= 30) {
    segments.add('new_customers');
  }
  if (ordersCount >= 2 && ordersCount <= 3) {
    segments.add('returning_customers');
  }
  if (ordersCount >= 4) {
    segments.add('regular_customers');
  }
  if (totalSpend >= 10000 || ordersCount >= 5) {
    segments.add('high_value_customers');
  }

  if (ordersCount > 0 && customer.last_purchase_at) {
    const lastPurchaseMs = new Date(customer.last_purchase_at).getTime();
    if (Number.isFinite(lastPurchaseMs)) {
      const daysSincePurchase = (now.getTime() - lastPurchaseMs) / (24 * 60 * 60 * 1000);
      if (daysSincePurchase >= 90) {
        segments.add('inactive_90d_customers');
      }
    }
  }

  const dobDays = daysUntilNextMonthDay(customer.date_of_birth, now);
  if (dobDays !== null && dobDays >= 0 && dobDays <= 14) {
    segments.add('upcoming_birthdays');
  }

  const annivDays = daysUntilNextMonthDay(customer.wedding_anniversary, now);
  if (annivDays !== null && annivDays >= 0 && annivDays <= 14) {
    segments.add('upcoming_anniversaries');
  }

  return Array.from(segments);
}

// ============================================================================
// SERVER-AUTHORITATIVE AUTOMATIC DISCOUNT ENGINE
// ============================================================================
export interface PersonalizedOfferRecord {
  id: string;
  offer_code?: string;
  customer_id: string;
  occasion_name: string;
  internal_discount_type: 'percentage' | 'fixed';
  internal_discount_value: number;
  min_order_amount: number;
  max_discount_amount: number | null;
  eligible_category_slugs: string[];
  eligible_product_ids: string[];
  allow_stacking: boolean;
  priority: number;
  valid_from: string;
  valid_until: string;
  max_redemptions: number;
  redemption_count: number;
  status: 'active' | 'redeemed' | 'expired' | 'revoked';
}

export interface EvaluatedCartItem {
  id: string;
  categorySlug: string;
  price: number;
  quantity: number;
}

export interface DiscountEngineSettings {
  default_priority_mode: 'highest_discount' | 'explicit_priority' | 'soonest_expiry';
  stacking_enabled_globally: boolean;
}

export interface OfferEvaluationResult {
  applied: boolean;
  badgeText: string;
  cartSubtotal: number;
  discountAmount: number;
  finalPayableAmount: number;
  primaryOfferId: string | null;
  appliedOfferIds: string[];
  occasionLabel: string | null;
  reasonIfNotApplied?: string;
}

function roundInr(value: number): number {
  return Math.max(0, Math.round(value * 100) / 100);
}

export function computeSingleOfferDiscount(
  offer: PersonalizedOfferRecord,
  cartItems: EvaluatedCartItem[],
  cartSubtotal: number,
  now: Date = new Date()
): { eligible: boolean; discountAmount: number; reason?: string } {
  if (offer.status !== 'active') {
    return { eligible: false, discountAmount: 0, reason: `Offer status is ${offer.status}` };
  }
  const nowMs = now.getTime();
  const fromMs = new Date(offer.valid_from).getTime();
  const untilMs = new Date(offer.valid_until).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(untilMs) || nowMs < fromMs || nowMs > untilMs) {
    return { eligible: false, discountAmount: 0, reason: 'Offer is outside validity window' };
  }
  if (Number(offer.redemption_count || 0) >= Number(offer.max_redemptions || 1)) {
    return { eligible: false, discountAmount: 0, reason: 'Offer redemption limit reached' };
  }
  const minOrder = Math.max(0, Number(offer.min_order_amount || 0));
  if (cartSubtotal < minOrder) {
    return { eligible: false, discountAmount: 0, reason: 'Cart below minimum order value' };
  }

  const allowedCats = Array.isArray(offer.eligible_category_slugs)
    ? offer.eligible_category_slugs.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
    : [];
  const allowedProds = Array.isArray(offer.eligible_product_ids)
    ? offer.eligible_product_ids.map((s) => String(s).trim()).filter(Boolean)
    : [];

  let eligibleSubtotal = 0;
  for (const item of cartItems) {
    const lineTotal = Number(item.price) * Number(item.quantity);
    if (!Number.isFinite(lineTotal) || lineTotal <= 0) continue;

    const catOk = allowedCats.length === 0 || allowedCats.includes(String(item.categorySlug || '').toLowerCase());
    const prodOk = allowedProds.length === 0 || allowedProds.includes(String(item.id));
    if (catOk && prodOk) {
      eligibleSubtotal += lineTotal;
    }
  }

  if (eligibleSubtotal <= 0) {
    return { eligible: false, discountAmount: 0, reason: 'No cart items match eligible categories/products' };
  }

  const val = Math.max(0, Number(offer.internal_discount_value || 0));
  let rawDiscount = 0;
  if (offer.internal_discount_type === 'percentage') {
    rawDiscount = (eligibleSubtotal * Math.min(val, 90)) / 100;
  } else {
    rawDiscount = Math.min(val, eligibleSubtotal);
  }

  if (offer.max_discount_amount !== null && offer.max_discount_amount !== undefined) {
    const cap = Math.max(0, Number(offer.max_discount_amount));
    if (cap > 0) rawDiscount = Math.min(rawDiscount, cap);
  }

  // Always preserve at least ₹1 payable when subtotal >= 1 so online payment flows succeed
  const maxAllowedDiscount = cartSubtotal >= 1 ? Math.max(0, cartSubtotal - 1) : 0;
  const finalDiscount = roundInr(Math.min(rawDiscount, maxAllowedDiscount));

  if (finalDiscount <= 0) {
    return { eligible: false, discountAmount: 0, reason: 'Computed discount is zero' };
  }

  return { eligible: true, discountAmount: finalDiscount };
}

export function evaluateEligibleOffers(
  offers: PersonalizedOfferRecord[],
  cartItems: EvaluatedCartItem[],
  settings: DiscountEngineSettings = {
    default_priority_mode: 'highest_discount',
    stacking_enabled_globally: false,
  },
  now: Date = new Date()
): OfferEvaluationResult {
  const cartSubtotal = roundInr(
    cartItems.reduce((sum, item) => {
      const price = Number(item.price);
      const qty = Number(item.quantity);
      if (!Number.isFinite(price) || !Number.isFinite(qty) || price <= 0 || qty <= 0) return sum;
      return sum + price * qty;
    }, 0)
  );

  if (cartSubtotal <= 0 || offers.length === 0) {
    return {
      applied: false,
      badgeText: '',
      cartSubtotal,
      discountAmount: 0,
      finalPayableAmount: cartSubtotal,
      primaryOfferId: null,
      appliedOfferIds: [],
      occasionLabel: null,
    };
  }

  const candidates = offers
    .map((offer) => {
      const result = computeSingleOfferDiscount(offer, cartItems, cartSubtotal, now);
      return { offer, ...result };
    })
    .filter((c) => c.eligible && c.discountAmount > 0);

  if (candidates.length === 0) {
    return {
      applied: false,
      badgeText: '',
      cartSubtotal,
      discountAmount: 0,
      finalPayableAmount: cartSubtotal,
      primaryOfferId: null,
      appliedOfferIds: [],
      occasionLabel: null,
    };
  }

  candidates.sort((a, b) => {
    if (settings.default_priority_mode === 'explicit_priority') {
      if (a.offer.priority !== b.offer.priority) return b.offer.priority - a.offer.priority;
      return b.discountAmount - a.discountAmount;
    }
    if (settings.default_priority_mode === 'soonest_expiry') {
      const aExp = new Date(a.offer.valid_until).getTime();
      const bExp = new Date(b.offer.valid_until).getTime();
      if (aExp !== bExp) return aExp - bExp;
      return b.discountAmount - a.discountAmount;
    }
    // Default: highest_discount
    if (b.discountAmount !== a.discountAmount) return b.discountAmount - a.discountAmount;
    return b.offer.priority - a.offer.priority;
  });

  const best = candidates[0];
  let totalDiscount = best.discountAmount;
  const appliedIds: string[] = [best.offer.id];

  if (settings.stacking_enabled_globally && best.offer.allow_stacking) {
    const maxAllowed = cartSubtotal >= 1 ? Math.max(0, cartSubtotal - 1) : 0;
    for (let i = 1; i < candidates.length; i++) {
      const next = candidates[i];
      if (!next.offer.allow_stacking) continue;
      if (totalDiscount >= maxAllowed) break;
      const remainingCap = roundInr(maxAllowed - totalDiscount);
      const addAmt = roundInr(Math.min(next.discountAmount, remainingCap));
      if (addAmt > 0) {
        totalDiscount = roundInr(totalDiscount + addAmt);
        appliedIds.push(next.offer.id);
      }
    }
  }

  const finalPayableAmount = roundInr(Math.max(0, cartSubtotal - totalDiscount));
  return {
    applied: totalDiscount > 0,
    badgeText: totalDiscount > 0 ? '🎁 Special Occasion Surprise Applied!' : '',
    cartSubtotal,
    discountAmount: totalDiscount,
    finalPayableAmount,
    primaryOfferId: best.offer.id,
    appliedOfferIds: appliedIds,
    occasionLabel: best.offer.occasion_name || 'Special Occasion',
  };
}

// ============================================================================
// TAMPER-PROOF HMAC OFFER QUOTE TOKEN
// ============================================================================
const FALLBACK_QUOTE_SECRET = crypto.randomBytes(32).toString('hex');

function getQuoteSecret(): string {
  return (
    process.env.MARKETING_QUOTE_SECRET ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    FALLBACK_QUOTE_SECRET
  );
}

export function computeCartFingerprint(items: Array<{ id: string; quantity: number }>): string {
  const normalized = items
    .map((it) => `${String(it.id).trim()}:${Math.max(1, Math.floor(Number(it.quantity) || 1))}`)
    .sort()
    .join('|');
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
}

export interface SignedOfferQuotePayload {
  uid: string;
  customerId: string;
  offerIds: string[];
  primaryOfferId: string;
  cartSubtotal: number;
  discountAmount: number;
  finalPayableAmount: number;
  cartHash: string;
  exp: number;
}

export function signOfferQuote(payload: SignedOfferQuotePayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getQuoteSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyOfferQuote(token: string): SignedOfferQuotePayload | null {
  try {
    const [body, sig] = String(token || '').split('.');
    if (!body || !sig) return null;
    const expected = crypto.createHmac('sha256', getQuoteSecret()).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SignedOfferQuotePayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

// ============================================================================
// META WHATSAPP BUSINESS CLOUD API (SERVER-SIDE ONLY)
// ============================================================================
export function getWhatsAppConfigStatus() {
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const wabaId = (process.env.WHATSAPP_WABA_ID || '').trim();
  const webhookVerifyToken = (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim();
  const appSecret = (process.env.WHATSAPP_APP_SECRET || '').trim();
  const apiVersion = (process.env.WHATSAPP_API_VERSION || 'v21.0').trim();

  return {
    configured: Boolean(accessToken && phoneNumberId),
    hasAccessToken: Boolean(accessToken),
    hasPhoneNumberId: Boolean(phoneNumberId),
    hasWabaId: Boolean(wabaId),
    hasWebhookVerifyToken: Boolean(webhookVerifyToken),
    hasAppSecret: Boolean(appSecret),
    apiVersion,
  };
}

export async function sendMetaWhatsAppTemplate({
  toPhoneE164,
  templateName,
  languageCode = 'en',
  bodyParams = [],
}: {
  toPhoneE164: string;
  templateName: string;
  languageCode?: string;
  bodyParams?: string[];
}): Promise<{ ok: boolean; messageId?: string; error?: string; notConfigured?: boolean }> {
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const apiVersion = (process.env.WHATSAPP_API_VERSION || 'v21.0').trim();

  if (!accessToken || !phoneNumberId) {
    return {
      ok: false,
      notConfigured: true,
      error: 'Meta WhatsApp Business Cloud API credentials are not configured in server environment.',
    };
  }

  // Enforce strict no-discount-leak rule on every dynamic template parameter
  for (const param of bodyParams) {
    const check = validateMarketingCopy(`Greeting for ${param}`);
    if (!check.valid) {
      return {
        ok: false,
        error: `Blocked WhatsApp dispatch due to message policy violation: ${check.violations[0]}`,
      };
    }
  }

  const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: toPhoneE164,
        type: 'template',
        template: {
          name: templateName,
          language: { code: languageCode },
          ...(bodyParams.length > 0
            ? {
                components: [
                  {
                    type: 'body',
                    parameters: bodyParams.map((text) => ({ type: 'text', text: String(text).slice(0, 120) })),
                  },
                ],
              }
            : {}),
        },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!res.ok || !data.messages?.[0]?.id) {
      return {
        ok: false,
        error: data.error?.message || `Meta WhatsApp API returned HTTP ${res.status}`,
      };
    }

    return { ok: true, messageId: data.messages[0].id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error calling Meta WhatsApp Cloud API',
    };
  }
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  appSecret: string
): boolean {
  if (!signatureHeader || !appSecret) return false;
  if (!signatureHeader.startsWith('sha256=')) return false;
  const receivedHex = signatureHeader.slice(7).trim();
  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(receivedHex, 'utf8');
  const b = Buffer.from(expectedHex, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
