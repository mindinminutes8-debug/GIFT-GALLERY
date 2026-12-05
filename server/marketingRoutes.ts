import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  addDaysIst,
  classifyCustomerSegments,
  computeCartFingerprint,
  daysUntilNextMonthDay,
  evaluateEligibleOffers,
  getIstDateParts,
  getWhatsAppConfigStatus,
  matchesMonthDay,
  normalizePhoneE164,
  sendMetaWhatsAppTemplate,
  signOfferQuote,
  VALID_SEGMENTS,
  validateDateOfBirth,
  validateMarketingCopy,
  validateOptionalDate,
  verifyMetaWebhookSignature,
  verifyOfferQuote,
  type CustomerSegment,
  type DiscountEngineSettings,
  type EvaluatedCartItem,
  type PersonalizedOfferRecord,
} from './marketingEngine.ts';

export interface VerifiedActor {
  uid: string;
  email: string;
  emailVerified: boolean;
  provider?: 'firebase' | 'supabase' | 'cron';
}

export interface MarketingRouteDeps {
  getSupabaseClient: (mode: 'public' | 'admin') => { client: SupabaseClient; hasSecretKey: boolean };
  verifyFirebaseIdToken: (token: string) => Promise<VerifiedActor | null>;
  isVerifiedActiveAdmin: (actor: VerifiedActor) => Promise<boolean>;
  requireTrustedOrigin: (req: Request, res: Response, next: NextFunction) => void;
  rateLimiter: (req: Request, res: Response, next: NextFunction) => void;
}

interface MarketingRequest extends Request {
  authUser?: VerifiedActor;
  rawBody?: Buffer;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MIGRATION_FILE_PATH = 'supabase/migrations/20261203_smart_occasion_marketing.sql';

function isSchemaMissingError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('could not find the table') ||
    msg.includes('column') && msg.includes('does not exist')
  );
}

function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  // Prevent CSV formula injection in spreadsheet apps
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function createMarketingRouter(deps: MarketingRouteDeps) {
  const router = express.Router();

  async function requireCustomerAuth(req: MarketingRequest, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const verified = await deps.verifyFirebaseIdToken(token);
    if (!verified) {
      res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
      return;
    }
    req.authUser = { ...verified, provider: 'firebase' };
    next();
  }

  async function verifyAdminBearerToken(token: string): Promise<VerifiedActor | null> {
    if (!token) return null;

    // 1. Try Firebase ID token first
    const fbUser = await deps.verifyFirebaseIdToken(token);
    if (fbUser && (await deps.isVerifiedActiveAdmin(fbUser))) {
      return { ...fbUser, provider: 'firebase' };
    }

    // 2. Try Supabase Admin JWT (used by /admin dashboard)
    try {
      const { client } = deps.getSupabaseClient('admin');
      const { data, error } = await client.auth.getUser(token);
      if (!error && data?.user?.email) {
        const sbActor: VerifiedActor = {
          uid: data.user.id,
          email: data.user.email.trim().toLowerCase(),
          emailVerified: Boolean(data.user.email_confirmed_at || data.user.confirmed_at),
          provider: 'supabase',
        };
        if (await deps.isVerifiedActiveAdmin(sbActor)) {
          return sbActor;
        }
      }
    } catch {
      // ignore and fail closed
    }

    return null;
  }

  async function requireDualAdminAuth(req: MarketingRequest, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const admin = await verifyAdminBearerToken(token);
    if (!admin) {
      res.status(403).json({ error: 'Authorized admin access is required.' });
      return;
    }
    req.authUser = admin;
    next();
  }

  function getAdminDbOrFail(res: Response): SupabaseClient | null {
    try {
      const { client, hasSecretKey } = deps.getSupabaseClient('admin');
      if (!hasSecretKey) {
        res.status(503).json({
          error:
            'SUPABASE_SECRET_KEY (service role key) is required on the server for Smart Occasion Marketing.',
        });
        return null;
      }
      return client;
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Supabase is not configured.',
      });
      return null;
    }
  }

  async function findOrCreateCustomerByFirebase(
    client: SupabaseClient,
    actor: VerifiedActor
  ): Promise<{ customer: Record<string, unknown> | null; schemaMissing?: boolean; error?: string }> {
    const { data: byUid, error: uidErr } = await client
      .from('customers')
      .select('*')
      .eq('external_uid', actor.uid)
      .maybeSingle();

    if (uidErr) {
      if (isSchemaMissingError(uidErr)) return { customer: null, schemaMissing: true };
      return { customer: null, error: uidErr.message };
    }
    if (byUid) return { customer: byUid };

    // Check by email in case a customer record existed prior to linking external_uid
    if (actor.email) {
      const { data: byEmail, error: emailErr } = await client
        .from('customers')
        .select('*')
        .ilike('email', actor.email)
        .limit(1)
        .maybeSingle();

      if (!emailErr && byEmail) {
        const { data: updated } = await client
          .from('customers')
          .update({ external_uid: actor.uid })
          .eq('id', byEmail.id)
          .select('*')
          .maybeSingle();
        return { customer: updated || byEmail };
      }
    }

    const { data: inserted, error: insertErr } = await client
      .from('customers')
      .insert({
        external_uid: actor.uid,
        email: actor.email || `${actor.uid}@customer.local`,
        full_name: '',
        phone: '',
        whatsapp_marketing_consent: false,
      })
      .select('*')
      .single();

    if (insertErr) {
      if (isSchemaMissingError(insertErr)) return { customer: null, schemaMissing: true };
      return { customer: null, error: insertErr.message };
    }

    return { customer: inserted };
  }

  // ===========================================================================
  // 1. CUSTOMER PROFILE, DOB, OCCASIONS & CONSENT ROUTES
  // ===========================================================================
  router.get(
    '/customer/profile',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireCustomerAuth,
    async (req: MarketingRequest, res) => {
      const client = getAdminDbOrFail(res);
      if (!client || !req.authUser) return;

      const found = await findOrCreateCustomerByFirebase(client, req.authUser);
      if (found.schemaMissing) {
        res.json({
          schemaReady: false,
          migrationFile: MIGRATION_FILE_PATH,
          profile: null,
          specialDates: [],
        });
        return;
      }
      if (found.error || !found.customer) {
        res.status(502).json({ error: found.error || 'Could not load customer profile.' });
        return;
      }

      const customer = found.customer;
      const { data: specialDates, error: datesErr } = await client
        .from('customer_occasions')
        .select('id, label, relation, occasion_type, occasion_date, notes, is_active')
        .eq('customer_id', customer.id)
        .eq('is_active', true)
        .order('occasion_date', { ascending: true });

      if (datesErr && isSchemaMissingError(datesErr)) {
        res.json({
          schemaReady: false,
          migrationFile: MIGRATION_FILE_PATH,
          profile: null,
          specialDates: [],
        });
        return;
      }

      const hasDob = Boolean(customer.date_of_birth);
      const hasName = String(customer.full_name || '').trim().length >= 2;
      const hasPhone = Boolean(normalizePhoneE164(String(customer.phone || '')));

      res.json({
        schemaReady: true,
        profileComplete: hasDob && hasName && hasPhone,
        profile: {
          id: customer.id,
          fullName: String(customer.full_name || ''),
          phone: String(customer.phone || ''),
          email: String(customer.email || req.authUser.email || ''),
          dateOfBirth: customer.date_of_birth ? String(customer.date_of_birth).slice(0, 10) : '',
          weddingAnniversary: customer.wedding_anniversary
            ? String(customer.wedding_anniversary).slice(0, 10)
            : '',
          partnerBirthday: customer.partner_birthday
            ? String(customer.partner_birthday).slice(0, 10)
            : '',
          preferredGiftCategories: Array.isArray(customer.preferred_gift_categories)
            ? customer.preferred_gift_categories
            : [],
          whatsappMarketingConsent: Boolean(customer.whatsapp_marketing_consent),
          whatsappConsentAt: customer.whatsapp_consent_at || null,
          marketingOptOutAt: customer.marketing_opt_out_at || null,
          profileCompletedAt: customer.profile_completed_at || null,
        },
        specialDates: (specialDates || []).map((d) => ({
          id: d.id,
          label: d.label,
          relation: d.relation || '',
          occasionType: d.occasion_type || 'custom',
          occasionDate: String(d.occasion_date).slice(0, 10),
          notes: d.notes || '',
        })),
      });
    }
  );

  router.put(
    '/customer/profile',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireCustomerAuth,
    async (req: MarketingRequest, res) => {
      const client = getAdminDbOrFail(res);
      if (!client || !req.authUser) return;

      const body = (req.body || {}) as Record<string, unknown>;
      const fullName = String(body.fullName || '').trim();
      const phone = String(body.phone || '').trim();
      const email = String(body.email || req.authUser.email || '').trim().toLowerCase();

      if (fullName.length < 2 || fullName.length > 120) {
        res.status(400).json({ error: 'Full Name must be between 2 and 120 characters.' });
        return;
      }

      const normalizedPhone = normalizePhoneE164(phone);
      if (!normalizedPhone) {
        res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number (or E.164 number).' });
        return;
      }

      const dobCheck = validateDateOfBirth(body.dateOfBirth as string);
      if (!dobCheck.valid || !dobCheck.normalized) {
        res.status(400).json({ error: dobCheck.error });
        return;
      }

      const annivCheck = validateOptionalDate(body.weddingAnniversary as string, {
        allowFuture: false,
        label: 'Wedding Anniversary',
      });
      if (!annivCheck.valid) {
        res.status(400).json({ error: annivCheck.error });
        return;
      }

      const partnerDobCheck = validateOptionalDate(body.partnerBirthday as string, {
        allowFuture: false,
        label: "Partner's Birthday",
      });
      if (!partnerDobCheck.valid) {
        res.status(400).json({ error: partnerDobCheck.error });
        return;
      }

      const preferredGiftCategories = Array.isArray(body.preferredGiftCategories)
        ? Array.from(
            new Set(
              body.preferredGiftCategories
                .map((c) => String(c || '').trim().slice(0, 60))
                .filter(Boolean)
            )
          ).slice(0, 15)
        : [];

      const whatsappConsent = Boolean(body.whatsappMarketingConsent);
      const consentSource = String(body.consentSource || 'profile_form').trim().slice(0, 60);

      const found = await findOrCreateCustomerByFirebase(client, req.authUser);
      if (found.schemaMissing) {
        res.status(503).json({
          schemaMissing: true,
          migrationFile: MIGRATION_FILE_PATH,
          error: `Please run ${MIGRATION_FILE_PATH} in your Supabase SQL Editor first.`,
        });
        return;
      }
      if (found.error || !found.customer) {
        res.status(502).json({ error: found.error || 'Could not locate customer record.' });
        return;
      }

      const existing = found.customer;
      const nowIso = new Date().toISOString();
      const prevConsent = Boolean(existing.whatsapp_marketing_consent);

      const updatePayload: Record<string, unknown> = {
        full_name: fullName,
        phone,
        email: email || existing.email,
        date_of_birth: dobCheck.normalized,
        wedding_anniversary: annivCheck.normalized,
        partner_birthday: partnerDobCheck.normalized,
        preferred_gift_categories: preferredGiftCategories,
        whatsapp_marketing_consent: whatsappConsent,
        profile_completed_at: existing.profile_completed_at || nowIso,
      };

      if (whatsappConsent && !prevConsent) {
        updatePayload.whatsapp_consent_at = nowIso;
        updatePayload.whatsapp_consent_source = consentSource;
        updatePayload.marketing_opt_out_at = null;
      } else if (!whatsappConsent && prevConsent) {
        updatePayload.marketing_opt_out_at = nowIso;
      }

      const { data: saved, error: updateErr } = await client
        .from('customers')
        .update(updatePayload)
        .eq('id', existing.id)
        .select('*')
        .single();

      if (updateErr) {
        if (isSchemaMissingError(updateErr)) {
          res.status(503).json({
            schemaMissing: true,
            migrationFile: MIGRATION_FILE_PATH,
            error: `Please run ${MIGRATION_FILE_PATH} in your Supabase SQL Editor first.`,
          });
          return;
        }
        res.status(400).json({ error: updateErr.message });
        return;
      }

      // Optional sync of custom special dates array when provided
      if (Array.isArray(body.specialDates)) {
        const sanitizedDates: Array<{
          customer_id: string;
          label: string;
          relation: string;
          occasion_type: string;
          occasion_date: string;
          notes: string;
          is_active: boolean;
        }> = [];
        const allowedTypes = new Set([
          'birthday',
          'anniversary',
          'wedding',
          'graduation',
          'housewarming',
          'baby_shower',
          'custom',
        ]);

        for (const item of body.specialDates.slice(0, 20)) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const label = String(rec.label || '').trim().slice(0, 100);
          const dateCheck = validateOptionalDate(rec.occasionDate as string, {
            allowFuture: true,
            label: label || 'Special Date',
          });
          if (label.length >= 2 && dateCheck.valid && dateCheck.normalized) {
            const rawType = String(rec.occasionType || 'custom').trim().toLowerCase();
            sanitizedDates.push({
              customer_id: String(existing.id),
              label,
              relation: String(rec.relation || '').trim().slice(0, 80),
              occasion_type: allowedTypes.has(rawType) ? rawType : 'custom',
              occasion_date: dateCheck.normalized,
              notes: String(rec.notes || '').trim().slice(0, 300),
              is_active: true,
            });
          }
        }

        await client.from('customer_occasions').delete().eq('customer_id', existing.id);
        if (sanitizedDates.length > 0) {
          await client.from('customer_occasions').insert(sanitizedDates);
        }
      }

      const { data: latestDates } = await client
        .from('customer_occasions')
        .select('id, label, relation, occasion_type, occasion_date, notes')
        .eq('customer_id', existing.id)
        .eq('is_active', true)
        .order('occasion_date', { ascending: true });

      res.json({
        ok: true,
        profileComplete: true,
        profile: {
          id: saved.id,
          fullName: saved.full_name,
          phone: saved.phone,
          email: saved.email,
          dateOfBirth: String(saved.date_of_birth).slice(0, 10),
          weddingAnniversary: saved.wedding_anniversary
            ? String(saved.wedding_anniversary).slice(0, 10)
            : '',
          partnerBirthday: saved.partner_birthday ? String(saved.partner_birthday).slice(0, 10) : '',
          preferredGiftCategories: saved.preferred_gift_categories || [],
          whatsappMarketingConsent: Boolean(saved.whatsapp_marketing_consent),
          whatsappConsentAt: saved.whatsapp_consent_at || null,
          marketingOptOutAt: saved.marketing_opt_out_at || null,
          profileCompletedAt: saved.profile_completed_at || null,
        },
        specialDates: (latestDates || []).map((d) => ({
          id: d.id,
          label: d.label,
          relation: d.relation || '',
          occasionType: d.occasion_type || 'custom',
          occasionDate: String(d.occasion_date).slice(0, 10),
          notes: d.notes || '',
        })),
      });
    }
  );

  router.post(
    '/customer/marketing-opt-out',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireCustomerAuth,
    async (req: MarketingRequest, res) => {
      const client = getAdminDbOrFail(res);
      if (!client || !req.authUser) return;

      const found = await findOrCreateCustomerByFirebase(client, req.authUser);
      if (found.schemaMissing || !found.customer) {
        res.status(404).json({ error: 'Customer profile not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const { error } = await client
        .from('customers')
        .update({
          whatsapp_marketing_consent: false,
          marketing_opt_out_at: nowIso,
        })
        .eq('id', found.customer.id);

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      res.json({ ok: true, whatsappMarketingConsent: false, marketingOptOutAt: nowIso });
    }
  );

  // ===========================================================================
  // 2. SERVER-AUTHORITATIVE AUTOMATIC CHECKOUT DISCOUNT ENGINE
  //    Never trusts client-side prices or discount amounts.
  //    Never exposes internal percentage/formula before checkout.
  // ===========================================================================
  router.post(
    '/checkout/evaluate-offer',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireCustomerAuth,
    async (req: MarketingRequest, res) => {
      const client = getAdminDbOrFail(res);
      if (!client || !req.authUser) return;

      const body = (req.body || {}) as { items?: Array<{ id?: string; quantity?: number }> };
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (rawItems.length === 0 || rawItems.length > 50) {
        res.json({
          applied: false,
          badgeText: '',
          cartSubtotal: 0,
          discountAmount: 0,
          finalPayableAmount: 0,
        });
        return;
      }

      const found = await findOrCreateCustomerByFirebase(client, req.authUser);
      if (found.schemaMissing || !found.customer) {
        res.json({
          applied: false,
          badgeText: '',
          cartSubtotal: 0,
          discountAmount: 0,
          finalPayableAmount: 0,
        });
        return;
      }

      const productIds = Array.from(
        new Set(rawItems.map((it) => String(it?.id || '').trim()).filter(Boolean))
      );

      const { data: liveProducts, error: prodErr } = await client
        .from('products')
        .select('id, price, category_slug, status')
        .in('id', productIds);

      if (prodErr || !liveProducts) {
        res.status(502).json({ error: 'Unable to validate live product prices for offer calculation.' });
        return;
      }

      const prodMap = new Map(liveProducts.map((p) => [String(p.id), p]));
      const evaluatedItems: EvaluatedCartItem[] = [];
      for (const raw of rawItems) {
        const pid = String(raw?.id || '').trim();
        const qty = Math.max(1, Math.min(100, Math.floor(Number(raw?.quantity) || 1)));
        const prod = prodMap.get(pid);
        if (!prod || prod.status !== 'active') continue;
        evaluatedItems.push({
          id: pid,
          categorySlug: String(prod.category_slug || ''),
          price: Number(prod.price || 0),
          quantity: qty,
        });
      }

      if (evaluatedItems.length === 0) {
        res.json({
          applied: false,
          badgeText: '',
          cartSubtotal: 0,
          discountAmount: 0,
          finalPayableAmount: 0,
        });
        return;
      }

      const now = new Date();
      const [{ data: activeOffers, error: offerErr }, { data: settingsRow }] = await Promise.all([
        client
          .from('personalized_offers')
          .select('*')
          .eq('customer_id', found.customer.id)
          .eq('status', 'active')
          .lte('valid_from', now.toISOString())
          .gte('valid_until', now.toISOString()),
        client.from('campaign_settings').select('*').eq('id', 1).maybeSingle(),
      ]);

      if (offerErr) {
        if (isSchemaMissingError(offerErr)) {
          res.json({ applied: false, badgeText: '', discountAmount: 0 });
          return;
        }
        res.status(502).json({ error: offerErr.message });
        return;
      }

      // Exclude offers that already have reserved redemptions hitting max_redemptions
      const offerList = (activeOffers || []) as PersonalizedOfferRecord[];
      const eligibleOffers: PersonalizedOfferRecord[] = [];
      if (offerList.length > 0) {
        const { data: activeRes } = await client
          .from('offer_redemptions')
          .select('offer_id')
          .in(
            'offer_id',
            offerList.map((o) => o.id)
          )
          .eq('status', 'reserved');

        const reservedMap = new Map<string, number>();
        for (const r of activeRes || []) {
          reservedMap.set(r.offer_id, (reservedMap.get(r.offer_id) || 0) + 1);
        }

        for (const o of offerList) {
          const inFlight = reservedMap.get(o.id) || 0;
          if (Number(o.redemption_count || 0) + inFlight < Number(o.max_redemptions || 1)) {
            eligibleOffers.push(o);
          }
        }
      }

      const engineSettings: DiscountEngineSettings = {
        default_priority_mode:
          (settingsRow?.default_priority_mode as DiscountEngineSettings['default_priority_mode']) ||
          'highest_discount',
        stacking_enabled_globally: Boolean(settingsRow?.stacking_enabled_globally),
      };

      const evaluation = evaluateEligibleOffers(eligibleOffers, evaluatedItems, engineSettings, now);

      if (!evaluation.applied || !evaluation.primaryOfferId) {
        res.json({
          applied: false,
          badgeText: '',
          cartSubtotal: evaluation.cartSubtotal,
          discountAmount: 0,
          finalPayableAmount: evaluation.cartSubtotal,
        });
        return;
      }

      const cartHash = computeCartFingerprint(
        evaluatedItems.map((i) => ({ id: i.id, quantity: i.quantity }))
      );

      const offerToken = signOfferQuote({
        uid: req.authUser.uid,
        customerId: String(found.customer.id),
        offerIds: evaluation.appliedOfferIds,
        primaryOfferId: evaluation.primaryOfferId,
        cartSubtotal: evaluation.cartSubtotal,
        discountAmount: evaluation.discountAmount,
        finalPayableAmount: evaluation.finalPayableAmount,
        cartHash,
        exp: Date.now() + 15 * 60 * 1000, // 15-minute signed checkout quote
      });

      // Transparently show the checkout surprise badge & exact rupee discount
      // WITHOUT exposing internal percentage rules or admin formulas
      res.json({
        applied: true,
        badgeText: '🎁 Special Occasion Surprise Applied!',
        occasionLabel: evaluation.occasionLabel,
        cartSubtotal: evaluation.cartSubtotal,
        discountAmount: evaluation.discountAmount,
        finalPayableAmount: evaluation.finalPayableAmount,
        primaryOfferId: evaluation.primaryOfferId,
        offerToken,
      });
    }
  );

  // Reserve offer upon order creation (does NOT mark offer consumed until payment succeeds!)
  router.post(
    '/checkout/reserve-offer',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireCustomerAuth,
    async (req: MarketingRequest, res) => {
      const client = getAdminDbOrFail(res);
      if (!client || !req.authUser) return;

      const body = (req.body || {}) as {
        offerToken?: string;
        orderId?: string;
        items?: Array<{ id?: string; quantity?: number }>;
      };
      const orderId = String(body.orderId || '').trim();
      if (!orderId || orderId.length > 128) {
        res.status(400).json({ error: 'Valid orderId is required.' });
        return;
      }

      const quote = verifyOfferQuote(String(body.offerToken || ''));
      if (!quote || quote.uid !== req.authUser.uid) {
        res.status(400).json({ error: 'Offer quote expired or invalid. Please refresh checkout.' });
        return;
      }

      if (Array.isArray(body.items) && body.items.length > 0) {
        const cartHash = computeCartFingerprint(
          body.items.map((it) => ({
            id: String(it?.id || ''),
            quantity: Math.max(1, Math.floor(Number(it?.quantity) || 1)),
          }))
        );
        if (cartHash !== quote.cartHash) {
          res.status(409).json({
            error: 'Your bag changed after the surprise discount was calculated. Please review totals.',
          });
          return;
        }
      }

      const results = [];
      for (const offerId of quote.offerIds) {
        const { data, error } = await client.rpc('reserve_personalized_offer', {
          p_offer_id: offerId,
          p_customer_id: quote.customerId,
          p_order_id: orderId,
          p_order_subtotal: quote.cartSubtotal,
          p_discount_applied: quote.discountAmount,
          p_final_payable_amount: quote.finalPayableAmount,
        });
        if (error) {
          res.status(409).json({ error: error.message });
          return;
        }
        results.push(data);
      }

      res.json({
        ok: true,
        orderId,
        discountAmount: quote.discountAmount,
        primaryOfferId: quote.primaryOfferId,
        reservations: results,
      });
    }
  );

  // Release reserved offer if payment fails or customer cancels Stripe before completion
  router.post(
    '/checkout/release-offer',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireCustomerAuth,
    async (req: MarketingRequest, res) => {
      const client = getAdminDbOrFail(res);
      if (!client || !req.authUser) return;

      const body = (req.body || {}) as { orderId?: string; reason?: string };
      const orderId = String(body.orderId || '').trim();
      if (!orderId) {
        res.status(400).json({ error: 'orderId is required.' });
        return;
      }

      const found = await findOrCreateCustomerByFirebase(client, req.authUser);
      if (!found.customer) {
        res.status(404).json({ error: 'Customer not found.' });
        return;
      }

      // Ensure caller owns the reservation for this orderId
      const { data: owned } = await client
        .from('offer_redemptions')
        .select('id')
        .eq('order_id', orderId)
        .eq('customer_id', found.customer.id)
        .limit(1);

      if (!owned || owned.length === 0) {
        res.json({ ok: true, released: 0 });
        return;
      }

      const reason = body.reason === 'payment_failed' ? 'payment_failed' : 'payment_cancelled';
      const { data, error } = await client.rpc('release_offer_redemption', {
        p_order_id: orderId,
        p_reason: reason,
      });
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ ok: true, result: data });
    }
  );

  // ===========================================================================
  // 3. META WHATSAPP BUSINESS CLOUD API WEBHOOK (Verification + Status + STOP)
  // ===========================================================================
  router.get('/webhooks/whatsapp', (req, res) => {
    const mode = String(req.query['hub.mode'] || '');
    const token = String(req.query['hub.verify_token'] || '');
    const challenge = String(req.query['hub.challenge'] || '');
    const expectedToken = (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim();

    if (mode === 'subscribe' && expectedToken && token === expectedToken) {
      res.status(200).send(challenge);
      return;
    }
    res.sendStatus(403);
  });

  router.post('/webhooks/whatsapp', async (req: MarketingRequest, res) => {
    const appSecret = (process.env.WHATSAPP_APP_SECRET || '').trim();
    const signature = req.headers['x-hub-signature-256'] as string | undefined;

    if (!appSecret) {
      res.status(503).json({ error: 'WHATSAPP_APP_SECRET is not configured.' });
      return;
    }

    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    if (!verifyMetaWebhookSignature(rawBody, signature, appSecret)) {
      res.status(401).json({ error: 'Invalid Meta webhook signature.' });
      return;
    }

    try {
      const { client, hasSecretKey } = deps.getSupabaseClient('admin');
      if (!hasSecretKey) {
        res.sendStatus(200);
        return;
      }

      const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];
      for (const entry of entries) {
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const change of changes) {
          const val = change?.value || {};

          // Delivery status updates
          if (Array.isArray(val.statuses)) {
            for (const st of val.statuses) {
              const metaId = String(st?.id || '').trim();
              const status = String(st?.status || '').toLowerCase();
              if (!metaId) continue;

              const patch: Record<string, unknown> = {};
              if (status === 'sent') {
                patch.status = 'sent';
                patch.sent_at = new Date().toISOString();
              } else if (status === 'delivered') {
                patch.status = 'delivered';
                patch.delivered_at = new Date().toISOString();
              } else if (status === 'read') {
                patch.status = 'read';
                patch.read_at = new Date().toISOString();
              } else if (status === 'failed') {
                patch.status = 'failed';
                patch.error_message = String(st?.errors?.[0]?.title || 'Delivery failed').slice(0, 400);
              }
              if (Object.keys(patch).length > 0) {
                await client
                  .from('whatsapp_message_logs')
                  .update(patch)
                  .eq('meta_message_id', metaId);
              }
            }
          }

          // Customer opt-out replies ("STOP", "UNSUBSCRIBE", "OPT OUT")
          if (Array.isArray(val.messages)) {
            for (const msg of val.messages) {
              const fromPhone = normalizePhoneE164(String(msg?.from || ''));
              const textBody = String(msg?.text?.body || '').trim().toUpperCase();
              if (!fromPhone) continue;
              if (['STOP', 'UNSUBSCRIBE', 'OPT OUT', 'OPTOUT', 'CANCEL'].includes(textBody)) {
                const last10 = fromPhone.slice(-10);
                const { data: matched } = await client
                  .from('customers')
                  .select('id, phone');
                const idsToOptOut = (matched || [])
                  .filter((c) => normalizePhoneE164(c.phone)?.endsWith(last10))
                  .map((c) => c.id);

                if (idsToOptOut.length > 0) {
                  await client
                    .from('customers')
                    .update({
                      whatsapp_marketing_consent: false,
                      marketing_opt_out_at: new Date().toISOString(),
                    })
                    .in('id', idsToOptOut);
                }
              }
            }
          }
        }
      }
      res.sendStatus(200);
    } catch (err) {
      console.error('WhatsApp webhook processing error:', err);
      res.sendStatus(200);
    }
  });

  // ===========================================================================
  // 4. ADMIN ORDER OFFER FINALIZATION / RELEASE (Called by OrdersPanel on Paid / Reject)
  // ===========================================================================
  router.post(
    '/admin/marketing/orders/:orderId/offer-status',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req: MarketingRequest, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const orderId = String(req.params.orderId || '').trim();
      const action = String(req.body?.action || '').trim().toLowerCase();
      if (!orderId || !['finalize', 'release'].includes(action)) {
        res.status(400).json({ error: 'Valid orderId and action (finalize | release) required.' });
        return;
      }

      if (action === 'finalize') {
        const { data, error } = await client.rpc('finalize_offer_redemption', {
          p_order_id: orderId,
        });
        if (error) {
          if (isSchemaMissingError(error)) {
            res.json({ ok: true, skipped: true });
            return;
          }
          res.status(500).json({ error: error.message });
          return;
        }
        // Also update customer cached order stats if redemption exists
        const { data: rec } = await client
          .from('offer_redemptions')
          .select('customer_id, final_payable_amount')
          .eq('order_id', orderId)
          .maybeSingle();
        if (rec?.customer_id) {
          const { data: cust } = await client
            .from('customers')
            .select('total_orders_cached, total_spend_cached')
            .eq('id', rec.customer_id)
            .maybeSingle();
          if (cust) {
            await client
              .from('customers')
              .update({
                total_orders_cached: Number(cust.total_orders_cached || 0) + 1,
                total_spend_cached:
                  Number(cust.total_spend_cached || 0) + Number(rec.final_payable_amount || 0),
                last_purchase_at: new Date().toISOString(),
              })
              .eq('id', rec.customer_id);
          }
        }
        res.json({ ok: true, result: data });
      } else {
        const { data, error } = await client.rpc('release_offer_redemption', {
          p_order_id: orderId,
          p_reason: 'payment_rejected_by_admin',
        });
        if (error) {
          if (isSchemaMissingError(error)) {
            res.json({ ok: true, skipped: true });
            return;
          }
          res.status(500).json({ error: error.message });
          return;
        }
        res.json({ ok: true, result: data });
      }
    }
  );

  // ===========================================================================
  // 5. ADMIN DASHBOARD — SMART OCCASION MARKETING API
  // ===========================================================================
  router.get(
    '/admin/marketing/overview',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (_req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const now = new Date();
      const todayIst = getIstDateParts(now);

      const [
        custRes,
        occRes,
        campRes,
        offerRes,
        redRes,
        logRes,
        settingsRes,
      ] = await Promise.all([
        client.from('customers').select('*'),
        client.from('occasions').select('*').eq('is_active', true),
        client.from('occasion_campaigns').select('*'),
        client.from('personalized_offers').select('*'),
        client.from('offer_redemptions').select('*'),
        client.from('whatsapp_message_logs').select('*').order('created_at', { ascending: false }).limit(500),
        client.from('campaign_settings').select('*').eq('id', 1).maybeSingle(),
      ]);

      const firstErr =
        custRes.error ||
        occRes.error ||
        campRes.error ||
        offerRes.error ||
        redRes.error ||
        logRes.error ||
        settingsRes.error;

      if (firstErr) {
        if (isSchemaMissingError(firstErr)) {
          res.status(200).json({
            schemaReady: false,
            migrationFile: MIGRATION_FILE_PATH,
            whatsappConfig: getWhatsAppConfigStatus(),
            istDate: todayIst.isoDate,
          });
          return;
        }
        res.status(502).json({ error: firstErr.message });
        return;
      }

      const customers = custRes.data || [];
      const occasions = occRes.data || [];
      const campaigns = campRes.data || [];
      const offers = offerRes.data || [];
      const redemptions = redRes.data || [];
      const logs = logRes.data || [];

      const totalCustomersWithDob = customers.filter((c) => Boolean(c.date_of_birth)).length;
      const totalMarketingOptIn = customers.filter((c) => Boolean(c.whatsapp_marketing_consent)).length;

      let upcomingBirthdaysToday = 0;
      let upcomingBirthdays7d = 0;
      let upcomingBirthdays30d = 0;
      let upcomingAnniversaries30d = 0;

      for (const c of customers) {
        const bDays = daysUntilNextMonthDay(c.date_of_birth, now);
        if (bDays !== null) {
          if (bDays === 0) upcomingBirthdaysToday++;
          if (bDays <= 7) upcomingBirthdays7d++;
          if (bDays <= 30) upcomingBirthdays30d++;
        }
        const aDays = daysUntilNextMonthDay(c.wedding_anniversary, now);
        if (aDays !== null && aDays <= 30) {
          upcomingAnniversaries30d++;
        }
      }

      const upcomingFestivals30d = occasions.filter((o) => {
        if (o.category !== 'festival') return false;
        if (o.occasion_date) {
          const diff = Math.round(
            (new Date(String(o.occasion_date).slice(0, 10) + 'T00:00:00Z').getTime() -
              Date.UTC(todayIst.year, todayIst.month - 1, todayIst.day)) /
              (24 * 60 * 60 * 1000)
          );
          return diff >= 0 && diff <= 30;
        }
        if (o.month && o.day) {
          const fakeDate = `2000-${String(o.month).padStart(2, '0')}-${String(o.day).padStart(2, '0')}`;
          const d = daysUntilNextMonthDay(fakeDate, now);
          return d !== null && d <= 30;
        }
        return false;
      }).length;

      const activeCampaignsCount = campaigns.filter((c) => c.status === 'active').length;
      const scheduledCampaignsCount = campaigns.filter((c) => c.status === 'scheduled').length;

      const messagesSentTotal = logs.filter((l) => ['sent', 'delivered', 'read'].includes(l.status)).length;
      const messagesDeliveredTotal = logs.filter((l) => ['delivered', 'read'].includes(l.status)).length;
      const messagesFailedTotal = logs.filter((l) => l.status === 'failed').length;

      const activeOffersCount = offers.filter(
        (o) => o.status === 'active' && new Date(o.valid_until).getTime() >= now.getTime()
      ).length;

      const completedRedemptions = redemptions.filter((r) => r.status === 'redeemed');
      const offersRedeemedCount = completedRedemptions.length;
      const totalDiscountValueGiven = Math.round(
        completedRedemptions.reduce((sum, r) => sum + Number(r.discount_applied || 0), 0) * 100
      ) / 100;
      const revenueGeneratedFromCampaigns = Math.round(
        completedRedemptions.reduce((sum, r) => sum + Number(r.final_payable_amount || 0), 0) * 100
      ) / 100;
      const conversionRatePct =
        offers.length > 0 ? Math.round((offersRedeemedCount / offers.length) * 1000) / 10 : 0;

      res.json({
        schemaReady: true,
        istDate: todayIst.isoDate,
        whatsappConfig: getWhatsAppConfigStatus(),
        settings: settingsRes.data || null,
        metrics: {
          totalCustomers: customers.length,
          totalCustomersWithDob,
          totalMarketingOptIn,
          upcomingBirthdaysToday,
          upcomingBirthdays7d,
          upcomingBirthdays30d,
          upcomingAnniversaries30d,
          upcomingFestivals30d,
          activeCampaignsCount,
          scheduledCampaignsCount,
          messagesSentTotal,
          messagesDeliveredTotal,
          messagesFailedTotal,
          activeOffersCount,
          offersRedeemedCount,
          revenueGeneratedFromCampaigns,
          totalDiscountValueGiven,
          conversionRatePct,
        },
        recentLogs: logs.slice(0, 30),
      });
    }
  );

  // --- Occasions Calendar CRUD ---
  router.get(
    '/admin/marketing/occasions',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (_req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const { data, error } = await client
        .from('occasions')
        .select('*')
        .order('category', { ascending: true })
        .order('month', { ascending: true, nullsFirst: false })
        .order('day', { ascending: true, nullsFirst: false });

      if (error) {
        if (isSchemaMissingError(error)) {
          res.status(503).json({ schemaMissing: true, migrationFile: MIGRATION_FILE_PATH });
          return;
        }
        res.status(502).json({ error: error.message });
        return;
      }

      const now = new Date();
      const todayIst = getIstDateParts(now);

      const enriched = (data || []).map((occ) => {
        let daysUntil: number | null = null;
        if (occ.occasion_date) {
          daysUntil = Math.round(
            (new Date(String(occ.occasion_date).slice(0, 10) + 'T00:00:00Z').getTime() -
              Date.UTC(todayIst.year, todayIst.month - 1, todayIst.day)) /
              (24 * 60 * 60 * 1000)
          );
        } else if (occ.month && occ.day) {
          const refDate = `2000-${String(occ.month).padStart(2, '0')}-${String(occ.day).padStart(2, '0')}`;
          daysUntil = daysUntilNextMonthDay(refDate, now);
        }
        return { ...occ, days_until: daysUntil };
      });

      res.json({ occasions: enriched, istDate: todayIst.isoDate });
    }
  );

  router.post(
    '/admin/marketing/occasions',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const body = (req.body || {}) as Record<string, unknown>;
      const name = String(body.name || '').trim();
      const category = String(body.category || 'festival').trim();
      const recurrenceType = String(body.recurrence_type || 'lunar_configurable').trim();
      if (name.length < 2 || name.length > 120) {
        res.status(400).json({ error: 'Occasion name must be 2–120 characters.' });
        return;
      }
      if (!['personal', 'festival', 'gifting'].includes(category)) {
        res.status(400).json({ error: 'Invalid occasion category.' });
        return;
      }

      const slug =
        String(body.slug || '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-|-$/g, '') ||
        `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;

      const dateCheck = validateOptionalDate(body.occasion_date as string, {
        allowFuture: true,
        label: 'Occasion Date',
      });
      if (!dateCheck.valid) {
        res.status(400).json({ error: dateCheck.error });
        return;
      }

      let month = body.month ? Number(body.month) : null;
      let day = body.day ? Number(body.day) : null;
      let year = body.year ? Number(body.year) : null;
      if (dateCheck.normalized) {
        const [y, m, d] = dateCheck.normalized.split('-').map(Number);
        year = y;
        month = m;
        day = d;
      }

      const { data, error } = await client
        .from('occasions')
        .insert({
          slug,
          name,
          category,
          recurrence_type: recurrenceType,
          month,
          day,
          occasion_date: dateCheck.normalized,
          year,
          description: String(body.description || '').trim().slice(0, 300),
          is_active: body.is_active !== false,
        })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.status(201).json({ occasion: data });
    }
  );

  router.put(
    '/admin/marketing/occasions/:id',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const id = String(req.params.id || '').trim();
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid occasion ID.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (typeof body.name === 'string' && body.name.trim().length >= 2) {
        patch.name = body.name.trim().slice(0, 120);
      }
      if (typeof body.description === 'string') {
        patch.description = body.description.trim().slice(0, 300);
      }
      if (typeof body.is_active === 'boolean') {
        patch.is_active = body.is_active;
      }
      if (body.occasion_date !== undefined) {
        const dateCheck = validateOptionalDate(body.occasion_date as string, {
          allowFuture: true,
          label: 'Occasion Date',
        });
        if (!dateCheck.valid) {
          res.status(400).json({ error: dateCheck.error });
          return;
        }
        patch.occasion_date = dateCheck.normalized;
        if (dateCheck.normalized) {
          const [y, m, d] = dateCheck.normalized.split('-').map(Number);
          patch.year = y;
          patch.month = m;
          patch.day = d;
        }
      }

      const { data, error } = await client
        .from('occasions')
        .update(patch)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.json({ occasion: data });
    }
  );

  // --- Campaign Management CRUD (Strict Anti-Discount-Leak Enforcement) ---
  router.get(
    '/admin/marketing/campaigns',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (_req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const [{ data: campaigns, error }, { data: logs }, { data: offers }] = await Promise.all([
        client
          .from('occasion_campaigns')
          .select('*, occasion:occasions(id, name, slug, category)')
          .order('created_at', { ascending: false }),
        client.from('whatsapp_message_logs').select('campaign_id, status'),
        client.from('personalized_offers').select('campaign_id, redemption_count'),
      ]);

      if (error) {
        if (isSchemaMissingError(error)) {
          res.status(503).json({ schemaMissing: true, migrationFile: MIGRATION_FILE_PATH });
          return;
        }
        res.status(502).json({ error: error.message });
        return;
      }

      const enriched = (campaigns || []).map((c) => {
        const cLogs = (logs || []).filter((l) => l.campaign_id === c.id);
        const cOffers = (offers || []).filter((o) => o.campaign_id === c.id);
        return {
          ...c,
          stats: {
            sent: cLogs.filter((l) => ['sent', 'delivered', 'read'].includes(l.status)).length,
            delivered: cLogs.filter((l) => ['delivered', 'read'].includes(l.status)).length,
            failed: cLogs.filter((l) => l.status === 'failed').length,
            offersCreated: cOffers.length,
            redemptions: cOffers.reduce((s, o) => s + Number(o.redemption_count || 0), 0),
          },
        };
      });

      res.json({ campaigns: enriched });
    }
  );

  function validateCampaignPayload(body: Record<string, unknown>) {
    const name = String(body.name || '').trim();
    if (name.length < 2 || name.length > 140) {
      return { error: 'Campaign name must be 2–140 characters.' };
    }

    const targetSegment = String(body.target_segment || 'all_consented').trim() as CustomerSegment;
    if (!VALID_SEGMENTS.includes(targetSegment)) {
      return { error: 'Invalid customer segment selected.' };
    }

    const templateName = String(body.whatsapp_template_name || 'gift_gallery_occasion_surprise').trim();
    if (!/^[a-z0-9_]{2,120}$/.test(templateName)) {
      return {
        error: 'Meta WhatsApp template name must be lowercase letters, numbers, and underscores only.',
      };
    }

    const messagePreview = String(body.message_preview || '').trim();
    const copyCheck = validateMarketingCopy(messagePreview);
    if (!copyCheck.valid) {
      return {
        error: `WhatsApp message policy violation: ${copyCheck.violations[0]} Use surprise wording only (e.g., "A special surprise is waiting for you.").`,
      };
    }

    const discountType = body.internal_discount_type === 'fixed' ? 'fixed' : 'percentage';
    const discountValue = Number(body.internal_discount_value);
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      return { error: 'Internal offer value must be greater than 0.' };
    }
    if (discountType === 'percentage' && discountValue > 90) {
      return { error: 'Percentage discount cannot exceed 90%.' };
    }

    const advanceDays = Array.isArray(body.advance_days)
      ? Array.from(
          new Set(
            body.advance_days
              .map(Number)
              .filter((n) => Number.isInteger(n) && n >= 0 && n <= 30)
          )
        )
      : [3];

    if (advanceDays.length === 0) {
      return { error: 'Select at least one reminder timing (e.g., 7 days before, 3 days before, or on the day).' };
    }

    const status = String(body.status || 'draft').trim();
    if (!['draft', 'scheduled', 'active', 'paused', 'completed'].includes(status)) {
      return { error: 'Invalid campaign status.' };
    }

    return {
      payload: {
        name,
        occasion_id: body.occasion_id && UUID_REGEX.test(String(body.occasion_id)) ? String(body.occasion_id) : null,
        target_segment: targetSegment,
        status,
        whatsapp_template_name: templateName,
        whatsapp_template_language: String(body.whatsapp_template_language || 'en').trim().slice(0, 12),
        message_preview: messagePreview,
        advance_days: advanceDays,
        schedule_start_date: body.schedule_start_date ? String(body.schedule_start_date).slice(0, 10) : null,
        schedule_end_date: body.schedule_end_date ? String(body.schedule_end_date).slice(0, 10) : null,
        internal_discount_type: discountType,
        internal_discount_value: discountValue,
        min_order_amount: Math.max(0, Number(body.min_order_amount || 0)),
        max_discount_amount:
          body.max_discount_amount !== null && body.max_discount_amount !== '' && body.max_discount_amount !== undefined
            ? Math.max(1, Number(body.max_discount_amount))
            : null,
        eligible_category_slugs: Array.isArray(body.eligible_category_slugs)
          ? body.eligible_category_slugs.map(String).filter(Boolean)
          : [],
        eligible_product_ids: Array.isArray(body.eligible_product_ids)
          ? body.eligible_product_ids.map(String).filter(Boolean)
          : [],
        offer_validity_days: Math.max(1, Math.min(365, Math.floor(Number(body.offer_validity_days || 7)))),
        max_redemptions_per_customer: Math.max(
          1,
          Math.min(20, Math.floor(Number(body.max_redemptions_per_customer || 1)))
        ),
        allow_stacking: Boolean(body.allow_stacking),
        priority: Math.max(1, Math.min(1000, Math.floor(Number(body.priority || 10)))),
      },
    };
  }

  router.post(
    '/admin/marketing/campaigns',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req: MarketingRequest, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const parsed = validateCampaignPayload((req.body || {}) as Record<string, unknown>);
      if ('error' in parsed) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const { data, error } = await client
        .from('occasion_campaigns')
        .insert({ ...parsed.payload, created_by: req.authUser?.email || 'admin' })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.status(201).json({ campaign: data });
    }
  );

  router.put(
    '/admin/marketing/campaigns/:id',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const id = String(req.params.id || '').trim();
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid campaign ID.' });
        return;
      }

      const parsed = validateCampaignPayload((req.body || {}) as Record<string, unknown>);
      if ('error' in parsed) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const { data, error } = await client
        .from('occasion_campaigns')
        .update(parsed.payload)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.json({ campaign: data });
    }
  );

  router.patch(
    '/admin/marketing/campaigns/:id/status',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const id = String(req.params.id || '').trim();
      const status = String(req.body?.status || '').trim();
      if (!UUID_REGEX.test(id) || !['draft', 'scheduled', 'active', 'paused', 'completed'].includes(status)) {
        res.status(400).json({ error: 'Invalid campaign ID or status.' });
        return;
      }

      const { data, error } = await client
        .from('occasion_campaigns')
        .update({ status })
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.json({ campaign: data });
    }
  );

  router.delete(
    '/admin/marketing/campaigns/:id',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const id = String(req.params.id || '').trim();
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid campaign ID.' });
        return;
      }

      const { error } = await client.from('occasion_campaigns').delete().eq('id', id);
      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.json({ ok: true });
    }
  );

  // --- Internal Offer Management (Admin Only) ---
  router.get(
    '/admin/marketing/offers',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (_req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const { data, error } = await client
        .from('personalized_offers')
        .select('*, customer:customers(id, full_name, email, phone)')
        .order('created_at', { ascending: false })
        .limit(200);

      if (error) {
        if (isSchemaMissingError(error)) {
          res.status(503).json({ schemaMissing: true, migrationFile: MIGRATION_FILE_PATH });
          return;
        }
        res.status(502).json({ error: error.message });
        return;
      }
      res.json({ offers: data || [] });
    }
  );

  router.post(
    '/admin/marketing/offers',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const body = (req.body || {}) as Record<string, unknown>;
      const customerId = String(body.customer_id || '').trim();
      if (!UUID_REGEX.test(customerId)) {
        res.status(400).json({ error: 'Select a valid customer.' });
        return;
      }

      const discountType = body.internal_discount_type === 'fixed' ? 'fixed' : 'percentage';
      const discountValue = Number(body.internal_discount_value);
      if (!Number.isFinite(discountValue) || discountValue <= 0) {
        res.status(400).json({ error: 'Offer discount value must be positive.' });
        return;
      }
      if (discountType === 'percentage' && discountValue > 90) {
        res.status(400).json({ error: 'Percentage discount cannot exceed 90%.' });
        return;
      }

      const validityDays = Math.max(1, Math.min(365, Math.floor(Number(body.validity_days || 7))));
      const now = new Date();
      const validUntil = new Date(now.getTime() + validityDays * 24 * 60 * 60 * 1000).toISOString();

      const { data, error } = await client
        .from('personalized_offers')
        .insert({
          customer_id: customerId,
          occasion_name: String(body.occasion_name || 'Special Occasion').trim().slice(0, 120),
          occasion_year: getIstDateParts(now).year,
          internal_discount_type: discountType,
          internal_discount_value: discountValue,
          min_order_amount: Math.max(0, Number(body.min_order_amount || 0)),
          max_discount_amount:
            body.max_discount_amount !== null && body.max_discount_amount !== '' && body.max_discount_amount !== undefined
              ? Math.max(1, Number(body.max_discount_amount))
              : null,
          eligible_category_slugs: Array.isArray(body.eligible_category_slugs)
            ? body.eligible_category_slugs.map(String).filter(Boolean)
            : [],
          eligible_product_ids: Array.isArray(body.eligible_product_ids)
            ? body.eligible_product_ids.map(String).filter(Boolean)
            : [],
          allow_stacking: Boolean(body.allow_stacking),
          priority: Math.max(1, Math.min(1000, Math.floor(Number(body.priority || 10)))),
          valid_from: now.toISOString(),
          valid_until: validUntil,
          max_redemptions: Math.max(1, Math.min(20, Math.floor(Number(body.max_redemptions || 1)))),
          status: 'active',
        })
        .select('*, customer:customers(id, full_name, email, phone)')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.status(201).json({ offer: data });
    }
  );

  router.patch(
    '/admin/marketing/offers/:id/revoke',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const id = String(req.params.id || '').trim();
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid offer ID.' });
        return;
      }

      const { data, error } = await client
        .from('personalized_offers')
        .update({ status: 'revoked' })
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.json({ offer: data });
    }
  );

  // --- Customer Occasion Management + CSV Export ---
  router.get(
    '/admin/marketing/customers',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const [{ data: customers, error }, { data: customDates }] = await Promise.all([
        client.from('customers').select('*').order('created_at', { ascending: false }).limit(1000),
        client.from('customer_occasions').select('*').eq('is_active', true),
      ]);

      if (error) {
        if (isSchemaMissingError(error)) {
          res.status(503).json({ schemaMissing: true, migrationFile: MIGRATION_FILE_PATH });
          return;
        }
        res.status(502).json({ error: error.message });
        return;
      }

      const now = new Date();
      const search = String(req.query.search || '').trim().toLowerCase();
      const segmentFilter = String(req.query.segment || 'all').trim();
      const consentFilter = String(req.query.consent || 'all').trim();
      const format = String(req.query.format || 'json').trim().toLowerCase();

      const customByCustomer = new Map<string, Array<{ label: string; occasion_date: string }>>();
      for (const cd of customDates || []) {
        const list = customByCustomer.get(cd.customer_id) || [];
        list.push({ label: cd.label, occasion_date: String(cd.occasion_date).slice(0, 10) });
        customByCustomer.set(cd.customer_id, list);
      }

      const rows = (customers || [])
        .map((c) => {
          const segments = classifyCustomerSegments(c, now);
          const savedOccasions = customByCustomer.get(c.id) || [];
          return {
            id: c.id,
            fullName: c.full_name || '',
            email: c.email || '',
            phone: c.phone || '',
            dateOfBirth: c.date_of_birth ? String(c.date_of_birth).slice(0, 10) : '',
            weddingAnniversary: c.wedding_anniversary
              ? String(c.wedding_anniversary).slice(0, 10)
              : '',
            partnerBirthday: c.partner_birthday ? String(c.partner_birthday).slice(0, 10) : '',
            preferredGiftCategories: Array.isArray(c.preferred_gift_categories)
              ? c.preferred_gift_categories
              : [],
            savedOccasions,
            whatsappMarketingConsent: Boolean(c.whatsapp_marketing_consent),
            lastCampaignSentAt: c.last_campaign_sent_at || null,
            lastPurchaseAt: c.last_purchase_at || null,
            totalOrders: Number(c.total_orders_cached || 0),
            totalSpend: Number(c.total_spend_cached || 0),
            segments,
          };
        })
        .filter((row) => {
          if (search) {
            const hay = `${row.fullName} ${row.email} ${row.phone}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          if (segmentFilter !== 'all' && !row.segments.includes(segmentFilter as CustomerSegment)) {
            return false;
          }
          if (consentFilter === 'opted_in' && !row.whatsappMarketingConsent) return false;
          if (consentFilter === 'opted_out' && row.whatsappMarketingConsent) return false;
          return true;
        });

      if (format === 'csv') {
        const header = [
          'Customer Name',
          'Email',
          'Mobile Number',
          'Date of Birth',
          'Wedding Anniversary',
          'Partner Birthday',
          'Saved Special Occasions',
          'WhatsApp Consent',
          'Segments',
          'Last Campaign Sent',
          'Last Purchase',
          'Total Orders',
          'Total Spend (INR)',
        ];
        const lines = [header.map(escapeCsvCell).join(',')];
        for (const r of rows) {
          lines.push(
            [
              r.fullName,
              r.email,
              r.phone,
              r.dateOfBirth,
              r.weddingAnniversary,
              r.partnerBirthday,
              r.savedOccasions.map((o) => `${o.label} (${o.occasion_date})`).join('; '),
              r.whatsappMarketingConsent ? 'Opted In' : 'Not Consented',
              r.segments.join('; '),
              r.lastCampaignSentAt || '',
              r.lastPurchaseAt || '',
              r.totalOrders,
              r.totalSpend,
            ]
              .map(escapeCsvCell)
              .join(',')
          );
        }
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="gift-gallery-customer-occasions-${getIstDateParts(now).isoDate}.csv"`
        );
        res.send(lines.join('\n'));
        return;
      }

      res.json({ customers: rows });
    }
  );

  // --- Global Campaign Settings ---
  router.put(
    '/admin/marketing/settings',
    deps.requireTrustedOrigin,
    deps.rateLimiter,
    requireDualAdminAuth,
    async (req: MarketingRequest, res) => {
      const client = getAdminDbOrFail(res);
      if (!client) return;

      const body = (req.body || {}) as Record<string, unknown>;
      const priorityMode = String(body.default_priority_mode || 'highest_discount');
      if (!['highest_discount', 'explicit_priority', 'soonest_expiry'].includes(priorityMode)) {
        res.status(400).json({ error: 'Invalid default priority mode.' });
        return;
      }

      const patch = {
        daily_run_hour_ist: Math.max(0, Math.min(23, Math.floor(Number(body.daily_run_hour_ist ?? 9)))),
        max_messages_per_customer_per_week: Math.max(
          1,
          Math.min(14, Math.floor(Number(body.max_messages_per_customer_per_week ?? 2)))
        ),
        default_priority_mode: priorityMode,
        stacking_enabled_globally: Boolean(body.stacking_enabled_globally),
        whatsapp_automation_enabled: Boolean(body.whatsapp_automation_enabled),
        updated_by: req.authUser?.email || 'admin',
      };

      const { data, error } = await client
        .from('campaign_settings')
        .update(patch)
        .eq('id', 1)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.json({ settings: data });
    }
  );

  // --- Daily Automation Runner (Admin Manual Trigger OR Scheduled Cron via x-cron-secret) ---
  router.post(
    '/admin/marketing/run-daily',
    deps.rateLimiter,
    async (req: MarketingRequest, res) => {
      const cronSecret = (process.env.MARKETING_CRON_SECRET || '').trim();
      const providedCron = String(req.headers['x-cron-secret'] || '').trim();
      const cronAuthorized = Boolean(cronSecret && providedCron && providedCron === cronSecret);

      if (!cronAuthorized) {
        const authHeader = req.headers.authorization || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const admin = await verifyAdminBearerToken(token);
        if (!admin) {
          res.status(403).json({ error: 'Admin authorization or valid x-cron-secret is required.' });
          return;
        }
      }

      const client = getAdminDbOrFail(res);
      if (!client) return;

      const now = new Date();
      const todayIst = getIstDateParts(now);
      const waConfig = getWhatsAppConfigStatus();

      const summary = {
        runAt: now.toISOString(),
        istDate: todayIst.isoDate,
        whatsappConfigured: waConfig.configured,
        campaignsChecked: 0,
        offersCreated: 0,
        messagesSent: 0,
        messagesSkipped: 0,
        messagesFailed: 0,
      };

      try {
        await client
          .from('personalized_offers')
          .update({ status: 'expired' })
          .eq('status', 'active')
          .lt('valid_until', now.toISOString());

        const [settingsRes, campRes, custRes, customOccRes, recentLogRes] = await Promise.all([
          client.from('campaign_settings').select('*').eq('id', 1).maybeSingle(),
          client.from('occasion_campaigns').select('*, occasion:occasions(*)').in('status', ['active', 'scheduled']),
          client.from('customers').select('*'),
          client.from('customer_occasions').select('*').eq('is_active', true),
          client
            .from('whatsapp_message_logs')
            .select('customer_id, dedupe_key, status')
            .gte('created_at', new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()),
        ]);

        const anyErr = settingsRes.error || campRes.error || custRes.error;
        if (anyErr) {
          if (isSchemaMissingError(anyErr)) {
            res.status(503).json({
              schemaMissing: true,
              migrationFile: MIGRATION_FILE_PATH,
              error: `Run ${MIGRATION_FILE_PATH} in Supabase SQL Editor first.`,
            });
            return;
          }
          throw new Error(anyErr.message);
        }

        const maxPerWeek = Number(settingsRes.data?.max_messages_per_customer_per_week ?? 2);
        const waEnabled = Boolean(settingsRes.data?.whatsapp_automation_enabled);
        const weeklyCount = new Map<string, number>();
        const existingDedupe = new Set<string>();
        for (const l of recentLogRes.data || []) {
          existingDedupe.add(l.dedupe_key);
          if (l.customer_id && ['sent', 'delivered', 'read'].includes(l.status)) {
            weeklyCount.set(l.customer_id, (weeklyCount.get(l.customer_id) || 0) + 1);
          }
        }

        for (const campaign of campRes.data || []) {
          if (campaign.schedule_start_date && todayIst.isoDate < campaign.schedule_start_date) continue;
          if (campaign.schedule_end_date && todayIst.isoDate > campaign.schedule_end_date) continue;

          if (!validateMarketingCopy(String(campaign.message_preview || '')).valid) {
            summary.messagesSkipped++;
            continue;
          }

          summary.campaignsChecked++;
          const advanceDays: number[] =
            Array.isArray(campaign.advance_days) && campaign.advance_days.length > 0
              ? campaign.advance_days.map(Number)
              : [0];
          const occasion = campaign.occasion;

          for (const offset of advanceDays) {
            const target = addDaysIst(now, offset);

            for (const customer of custRes.data || []) {
              const segments = classifyCustomerSegments(customer, now);
              if (
                campaign.target_segment !== 'all_consented' &&
                !segments.includes(campaign.target_segment as CustomerSegment)
              ) {
                continue;
              }

              let matched = false;
              let occasionLabel = occasion?.name || campaign.name;

              if (occasion?.category === 'personal') {
                if (occasion.personal_field === 'date_of_birth') {
                  matched = matchesMonthDay(customer.date_of_birth, target.month, target.day, target.year);
                } else if (occasion.personal_field === 'wedding_anniversary') {
                  matched = matchesMonthDay(customer.wedding_anniversary, target.month, target.day, target.year);
                } else if (occasion.personal_field === 'partner_birthday') {
                  matched = matchesMonthDay(customer.partner_birthday, target.month, target.day, target.year);
                } else if (occasion.personal_field === 'custom') {
                  const foundCustom = (customOccRes.data || []).find(
                    (co) =>
                      co.customer_id === customer.id &&
                      matchesMonthDay(co.occasion_date, target.month, target.day, target.year)
                  );
                  if (foundCustom) {
                    matched = true;
                    occasionLabel = foundCustom.label;
                  }
                }
              } else if (occasion) {
                if (occasion.occasion_date) {
                  matched = String(occasion.occasion_date).slice(0, 10) === target.isoDate;
                } else if (occasion.month && occasion.day) {
                  matched = occasion.month === target.month && occasion.day === target.day;
                }
              }

              if (!matched) continue;

              // Ensure personalized offer exists (unique per customer+campaign+year)
              const { data: existingOffer } = await client
                .from('personalized_offers')
                .select('id')
                .eq('customer_id', customer.id)
                .eq('campaign_id', campaign.id)
                .eq('occasion_year', target.year)
                .maybeSingle();

              let offerId = existingOffer?.id || null;
              if (!offerId) {
                const validUntil = new Date(
                  now.getTime() + Number(campaign.offer_validity_days || 7) * 24 * 60 * 60 * 1000
                ).toISOString();
                const { data: created } = await client
                  .from('personalized_offers')
                  .insert({
                    customer_id: customer.id,
                    campaign_id: campaign.id,
                    occasion_id: occasion?.id || null,
                    occasion_name: occasionLabel,
                    occasion_year: target.year,
                    internal_discount_type: campaign.internal_discount_type,
                    internal_discount_value: campaign.internal_discount_value,
                    min_order_amount: campaign.min_order_amount || 0,
                    max_discount_amount: campaign.max_discount_amount || null,
                    eligible_category_slugs: campaign.eligible_category_slugs || [],
                    eligible_product_ids: campaign.eligible_product_ids || [],
                    allow_stacking: Boolean(campaign.allow_stacking),
                    priority: Number(campaign.priority || 10),
                    valid_from: now.toISOString(),
                    valid_until: validUntil,
                    max_redemptions: Number(campaign.max_redemptions_per_customer || 1),
                    status: 'active',
                  })
                  .select('id')
                  .maybeSingle();
                if (created?.id) {
                  offerId = created.id;
                  summary.offersCreated++;
                }
              }

              const dedupeKey = `${customer.id}:${campaign.id}:${target.isoDate}:d${offset}`;
              if (existingDedupe.has(dedupeKey)) {
                summary.messagesSkipped++;
                continue;
              }

              const phoneE164 = normalizePhoneE164(customer.phone);
              if (!customer.whatsapp_marketing_consent || !phoneE164) {
                await client.from('whatsapp_message_logs').upsert(
                  {
                    customer_id: customer.id,
                    campaign_id: campaign.id,
                    occasion_id: occasion?.id || null,
                    offer_id: offerId,
                    phone_e164: phoneE164 || 'missing',
                    template_name: campaign.whatsapp_template_name,
                    occasion_date: target.isoDate,
                    reminder_offset_days: offset,
                    dedupe_key: dedupeKey,
                    status: 'skipped_no_consent',
                    error_message: !customer.whatsapp_marketing_consent
                      ? 'Customer has not granted WhatsApp marketing consent'
                      : 'Customer mobile number missing/invalid',
                  },
                  { onConflict: 'dedupe_key', ignoreDuplicates: true }
                );
                summary.messagesSkipped++;
                continue;
              }

              const sentCount = weeklyCount.get(customer.id) || 0;
              if (sentCount >= maxPerWeek) {
                await client.from('whatsapp_message_logs').upsert(
                  {
                    customer_id: customer.id,
                    campaign_id: campaign.id,
                    occasion_id: occasion?.id || null,
                    offer_id: offerId,
                    phone_e164: phoneE164,
                    template_name: campaign.whatsapp_template_name,
                    occasion_date: target.isoDate,
                    reminder_offset_days: offset,
                    dedupe_key: dedupeKey,
                    status: 'skipped_frequency_cap',
                    error_message: `Weekly frequency cap reached (${sentCount}/${maxPerWeek})`,
                  },
                  { onConflict: 'dedupe_key', ignoreDuplicates: true }
                );
                summary.messagesSkipped++;
                continue;
              }

              if (!waEnabled || !waConfig.configured) {
                await client.from('whatsapp_message_logs').upsert(
                  {
                    customer_id: customer.id,
                    campaign_id: campaign.id,
                    occasion_id: occasion?.id || null,
                    offer_id: offerId,
                    phone_e164: phoneE164,
                    template_name: campaign.whatsapp_template_name,
                    occasion_date: target.isoDate,
                    reminder_offset_days: offset,
                    dedupe_key: dedupeKey,
                    status: 'skipped_not_configured',
                    error_message: !waConfig.configured
                      ? 'Meta WhatsApp Business Cloud API credentials not configured'
                      : 'WhatsApp automation is disabled in Campaign Settings',
                  },
                  { onConflict: 'dedupe_key', ignoreDuplicates: true }
                );
                summary.messagesSkipped++;
                continue;
              }

              const dispatch = await sendMetaWhatsAppTemplate({
                toPhoneE164: phoneE164,
                templateName: campaign.whatsapp_template_name,
                languageCode: campaign.whatsapp_template_language || 'en',
                bodyParams: [String(customer.full_name || 'Valued Patron').trim(), occasionLabel],
              });

              if (dispatch.ok && dispatch.messageId) {
                await client.from('whatsapp_message_logs').insert({
                  customer_id: customer.id,
                  campaign_id: campaign.id,
                  occasion_id: occasion?.id || null,
                  offer_id: offerId,
                  phone_e164: phoneE164,
                  template_name: campaign.whatsapp_template_name,
                  occasion_date: target.isoDate,
                  reminder_offset_days: offset,
                  dedupe_key: dedupeKey,
                  meta_message_id: dispatch.messageId,
                  status: 'sent',
                  sent_at: new Date().toISOString(),
                });
                await client
                  .from('customers')
                  .update({ last_campaign_sent_at: new Date().toISOString() })
                  .eq('id', customer.id);
                weeklyCount.set(customer.id, sentCount + 1);
                existingDedupe.add(dedupeKey);
                summary.messagesSent++;
              } else {
                await client.from('whatsapp_message_logs').insert({
                  customer_id: customer.id,
                  campaign_id: campaign.id,
                  occasion_id: occasion?.id || null,
                  offer_id: offerId,
                  phone_e164: phoneE164,
                  template_name: campaign.whatsapp_template_name,
                  occasion_date: target.isoDate,
                  reminder_offset_days: offset,
                  dedupe_key: dedupeKey,
                  status: 'failed',
                  error_message: String(dispatch.error || 'Failed to dispatch').slice(0, 400),
                });
                summary.messagesFailed++;
              }
            }
          }
        }

        await client
          .from('campaign_settings')
          .update({
            last_daily_run_at: now.toISOString(),
            last_daily_run_summary: summary,
          })
          .eq('id', 1);

        res.json({ ok: true, summary });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Daily occasion marketing job failed.',
        });
      }
    }
  );

  return router;
}
