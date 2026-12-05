// Supabase Edge Function: daily-occasion-marketing
// Scheduled daily at 9:00 AM IST (03:30 UTC) via Supabase pg_cron
// Runs server-side only with SUPABASE_SERVICE_ROLE_KEY & Meta WhatsApp Cloud API secrets.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const IST_TIMEZONE = 'Asia/Kolkata';

const FORBIDDEN_DISCOUNT_PATTERNS: RegExp[] = [
  /\d+\s*%/i,
  /(?:₹|rs\.?|inr)\s*\d+/i,
  /\b\d+\s*(?:rupees?|off|discount)\b/i,
  /\b(?:flat|upto|up\s+to)\s+\d+/i,
  /\b(?:percent|percentage)\b/i,
];

function containsForbiddenDiscountReveal(text: string): boolean {
  return FORBIDDEN_DISCOUNT_PATTERNS.some((pattern) => pattern.test(text));
}

function getIstDateParts(date: Date): { year: number; month: number; day: number; isoDate: string } {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const isoDate = formatter.format(date); // YYYY-MM-DD
  const [y, m, d] = isoDate.split('-').map(Number);
  return { year: y, month: m, day: d, isoDate };
}

function addDaysIst(baseDate: Date, days: number): { year: number; month: number; day: number; isoDate: string } {
  const shifted = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
  return getIstDateParts(shifted);
}

function normalizePhoneE164(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

function matchesMonthDay(dateStr: string | null | undefined, targetMonth: number, targetDay: number, targetYear: number): boolean {
  if (!dateStr) return false;
  const parts = String(dateStr).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return false;
  const [, month, day] = parts;
  if (month === targetMonth && day === targetDay) return true;
  // Leap-year Feb 29 celebrated on Feb 28 in non-leap years
  const isLeap = (targetYear % 4 === 0 && targetYear % 100 !== 0) || targetYear % 400 === 0;
  if (!isLeap && month === 2 && day === 29 && targetMonth === 2 && targetDay === 28) {
    return true;
  }
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const expectedCronSecret = Deno.env.get('MARKETING_CRON_SECRET') || '';
  const providedSecret = req.headers.get('x-cron-secret') || '';
  if (!expectedCronSecret || providedSecret !== expectedCronSecret) {
    return new Response(JSON.stringify({ error: 'Unauthorized cron request' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!supabaseUrl || !serviceKey) {
    return new Response(JSON.stringify({ error: 'Missing Supabase server credentials' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const whatsappToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN') || '';
  const whatsappPhoneId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') || '';
  const whatsappApiVersion = Deno.env.get('WHATSAPP_API_VERSION') || 'v21.0';
  const whatsappConfigured = Boolean(whatsappToken && whatsappPhoneId);

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const now = new Date();
  const todayIst = getIstDateParts(now);

  const summary = {
    runAt: now.toISOString(),
    istDate: todayIst.isoDate,
    whatsappConfigured,
    campaignsChecked: 0,
    offersCreated: 0,
    messagesSent: 0,
    messagesSkipped: 0,
    messagesFailed: 0,
  };

  try {
    // 1. Expire past-due personalized offers
    await supabase
      .from('personalized_offers')
      .update({ status: 'expired' })
      .eq('status', 'active')
      .lt('valid_until', now.toISOString());

    // 2. Load global settings
    const { data: settingsRow } = await supabase
      .from('campaign_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    const maxPerWeek = Number(settingsRow?.max_messages_per_customer_per_week ?? 2);
    const whatsappEnabled = Boolean(settingsRow?.whatsapp_automation_enabled);

    // 3. Load active/scheduled campaigns & occasions
    const { data: campaigns, error: campErr } = await supabase
      .from('occasion_campaigns')
      .select('*, occasion:occasions(*)')
      .in('status', ['active', 'scheduled']);

    if (campErr) throw campErr;

    const { data: customers, error: custErr } = await supabase
      .from('customers')
      .select('*');
    if (custErr) throw custErr;

    const { data: customOccasions } = await supabase
      .from('customer_occasions')
      .select('*')
      .eq('is_active', true);

    const weekAgoIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: recentLogs } = await supabase
      .from('whatsapp_message_logs')
      .select('customer_id, dedupe_key, status')
      .gte('created_at', weekAgoIso);

    const weeklyCountByCustomer = new Map<string, number>();
    const existingDedupeKeys = new Set<string>();
    for (const log of recentLogs || []) {
      existingDedupeKeys.add(log.dedupe_key);
      if (log.customer_id && ['sent', 'delivered', 'read'].includes(log.status)) {
        weeklyCountByCustomer.set(
          log.customer_id,
          (weeklyCountByCustomer.get(log.customer_id) || 0) + 1
        );
      }
    }

    for (const campaign of campaigns || []) {
      if (campaign.schedule_start_date && todayIst.isoDate < campaign.schedule_start_date) continue;
      if (campaign.schedule_end_date && todayIst.isoDate > campaign.schedule_end_date) continue;

      // Enforce strict no-discount-leak message rule before sending anything
      if (containsForbiddenDiscountReveal(String(campaign.message_preview || ''))) {
        summary.messagesSkipped++;
        continue;
      }

      summary.campaignsChecked++;
      const advanceDays: number[] = Array.isArray(campaign.advance_days) && campaign.advance_days.length > 0
        ? campaign.advance_days.map(Number).filter((n: number) => Number.isFinite(n) && n >= 0 && n <= 30)
        : [0];

      const occasion = campaign.occasion;

      for (const offsetDays of advanceDays) {
        const targetDate = addDaysIst(now, offsetDays);

        for (const customer of customers || []) {
          let occasionMatched = false;
          let occasionLabel = occasion?.name || campaign.name;

          if (occasion?.category === 'personal') {
            if (occasion.personal_field === 'date_of_birth') {
              occasionMatched = matchesMonthDay(customer.date_of_birth, targetDate.month, targetDate.day, targetDate.year);
            } else if (occasion.personal_field === 'wedding_anniversary') {
              occasionMatched = matchesMonthDay(customer.wedding_anniversary, targetDate.month, targetDate.day, targetDate.year);
            } else if (occasion.personal_field === 'partner_birthday') {
              occasionMatched = matchesMonthDay(customer.partner_birthday, targetDate.month, targetDate.day, targetDate.year);
            } else if (occasion.personal_field === 'custom') {
              const matchedCustom = (customOccasions || []).find(
                (co: { customer_id: string; occasion_date: string; label: string }) =>
                  co.customer_id === customer.id &&
                  matchesMonthDay(co.occasion_date, targetDate.month, targetDate.day, targetDate.year)
              );
              if (matchedCustom) {
                occasionMatched = true;
                occasionLabel = matchedCustom.label;
              }
            }
          } else if (occasion) {
            if (occasion.occasion_date) {
              occasionMatched = String(occasion.occasion_date).slice(0, 10) === targetDate.isoDate;
            } else if (occasion.month && occasion.day) {
              occasionMatched = occasion.month === targetDate.month && occasion.day === targetDate.day;
            }
          }

          if (!occasionMatched) continue;

          // Create/ensure personalized offer for the matched customer (even if marketing consent is false,
          // the customer still gets their automatic surprise discount at checkout; WhatsApp is strictly consent-gated)
          const validUntil = new Date(
            now.getTime() + Number(campaign.offer_validity_days || 7) * 24 * 60 * 60 * 1000
          ).toISOString();

          const { data: existingOffer } = await supabase
            .from('personalized_offers')
            .select('id')
            .eq('customer_id', customer.id)
            .eq('campaign_id', campaign.id)
            .eq('occasion_year', targetDate.year)
            .maybeSingle();

          let offerId = existingOffer?.id || null;
          if (!offerId) {
            const { data: createdOffer } = await supabase
              .from('personalized_offers')
              .insert({
                customer_id: customer.id,
                campaign_id: campaign.id,
                occasion_id: occasion?.id || null,
                occasion_name: occasionLabel,
                occasion_year: targetDate.year,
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

            if (createdOffer?.id) {
              offerId = createdOffer.id;
              summary.offersCreated++;
            }
          }

          const dedupeKey = `${customer.id}:${campaign.id}:${targetDate.isoDate}:d${offsetDays}`;
          if (existingDedupeKeys.has(dedupeKey)) {
            summary.messagesSkipped++;
            continue;
          }

          const phoneE164 = normalizePhoneE164(customer.phone || '');
          if (!customer.whatsapp_marketing_consent || !phoneE164) {
            await supabase.from('whatsapp_message_logs').upsert(
              {
                customer_id: customer.id,
                campaign_id: campaign.id,
                occasion_id: occasion?.id || null,
                offer_id: offerId,
                phone_e164: phoneE164 || 'missing',
                template_name: campaign.whatsapp_template_name,
                occasion_date: targetDate.isoDate,
                reminder_offset_days: offsetDays,
                dedupe_key: dedupeKey,
                status: 'skipped_no_consent',
                error_message: !customer.whatsapp_marketing_consent
                  ? 'Customer has not opted into WhatsApp marketing'
                  : 'Valid customer mobile number missing',
              },
              { onConflict: 'dedupe_key', ignoreDuplicates: true }
            );
            summary.messagesSkipped++;
            continue;
          }

          const sentThisWeek = weeklyCountByCustomer.get(customer.id) || 0;
          if (sentThisWeek >= maxPerWeek) {
            await supabase.from('whatsapp_message_logs').upsert(
              {
                customer_id: customer.id,
                campaign_id: campaign.id,
                occasion_id: occasion?.id || null,
                offer_id: offerId,
                phone_e164: phoneE164,
                template_name: campaign.whatsapp_template_name,
                occasion_date: targetDate.isoDate,
                reminder_offset_days: offsetDays,
                dedupe_key: dedupeKey,
                status: 'skipped_frequency_cap',
                error_message: `Weekly cap reached (${sentThisWeek}/${maxPerWeek})`,
              },
              { onConflict: 'dedupe_key', ignoreDuplicates: true }
            );
            summary.messagesSkipped++;
            continue;
          }

          if (!whatsappEnabled || !whatsappConfigured) {
            await supabase.from('whatsapp_message_logs').upsert(
              {
                customer_id: customer.id,
                campaign_id: campaign.id,
                occasion_id: occasion?.id || null,
                offer_id: offerId,
                phone_e164: phoneE164,
                template_name: campaign.whatsapp_template_name,
                occasion_date: targetDate.isoDate,
                reminder_offset_days: offsetDays,
                dedupe_key: dedupeKey,
                status: 'skipped_not_configured',
                error_message: !whatsappConfigured
                  ? 'Meta WhatsApp Cloud API credentials not configured in server environment'
                  : 'WhatsApp automation is disabled in Campaign Settings',
              },
              { onConflict: 'dedupe_key', ignoreDuplicates: true }
            );
            summary.messagesSkipped++;
            continue;
          }

          // Dispatch official Meta WhatsApp Business Cloud API approved template
          const customerName = String(customer.full_name || 'Valued Patron').trim();
          const metaRes = await fetch(
            `https://graph.facebook.com/${whatsappApiVersion}/${whatsappPhoneId}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${whatsappToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: phoneE164,
                type: 'template',
                template: {
                  name: campaign.whatsapp_template_name,
                  language: { code: campaign.whatsapp_template_language || 'en' },
                  components: [
                    {
                      type: 'body',
                      parameters: [
                        { type: 'text', text: customerName },
                        { type: 'text', text: occasionLabel },
                      ],
                    },
                  ],
                },
              }),
            }
          );

          const metaBody = await metaRes.json().catch(() => ({}));
          if (metaRes.ok && metaBody?.messages?.[0]?.id) {
            await supabase.from('whatsapp_message_logs').insert({
              customer_id: customer.id,
              campaign_id: campaign.id,
              occasion_id: occasion?.id || null,
              offer_id: offerId,
              phone_e164: phoneE164,
              template_name: campaign.whatsapp_template_name,
              occasion_date: targetDate.isoDate,
              reminder_offset_days: offsetDays,
              dedupe_key: dedupeKey,
              meta_message_id: metaBody.messages[0].id,
              status: 'sent',
              sent_at: new Date().toISOString(),
            });
            await supabase
              .from('customers')
              .update({ last_campaign_sent_at: new Date().toISOString() })
              .eq('id', customer.id);

            weeklyCountByCustomer.set(customer.id, sentThisWeek + 1);
            existingDedupeKeys.add(dedupeKey);
            summary.messagesSent++;
          } else {
            await supabase.from('whatsapp_message_logs').insert({
              customer_id: customer.id,
              campaign_id: campaign.id,
              occasion_id: occasion?.id || null,
              offer_id: offerId,
              phone_e164: phoneE164,
              template_name: campaign.whatsapp_template_name,
              occasion_date: targetDate.isoDate,
              reminder_offset_days: offsetDays,
              dedupe_key: dedupeKey,
              status: 'failed',
              error_message: String(metaBody?.error?.message || `HTTP ${metaRes.status}`).slice(0, 500),
            });
            summary.messagesFailed++;
          }
        }
      }
    }

    await supabase
      .from('campaign_settings')
      .update({
        last_daily_run_at: now.toISOString(),
        last_daily_run_summary: summary,
      })
      .eq('id', 1);

    return new Response(JSON.stringify({ ok: true, summary }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Daily occasion marketing job failed';
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
