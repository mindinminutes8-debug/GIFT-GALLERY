-- =============================================================================
-- Gift Gallery — Smart Occasion Marketing, Personalized Offers & Auto-Discount
-- Additive, idempotent migration (preserves all existing tables & data)
-- Run in Supabase Dashboard -> SQL Editor (or via Supabase CLI migrations)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 0. Ensure helper functions exist (compatible with 20261127_ecommerce_schema.sql)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Ensure public.customers exists if base migration wasn't applied yet
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  external_uid text UNIQUE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  address_line text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  pincode text NOT NULL DEFAULT '',
  loyalty_points integer NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
  lifetime_points_earned integer NOT NULL DEFAULT 0 CHECK (lifetime_points_earned >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 1. Extend public.customers with Occasion, DOB & Explicit Consent fields
-- -----------------------------------------------------------------------------
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS date_of_birth date,
  ADD COLUMN IF NOT EXISTS wedding_anniversary date,
  ADD COLUMN IF NOT EXISTS partner_birthday date,
  ADD COLUMN IF NOT EXISTS preferred_gift_categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS whatsapp_marketing_consent boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS whatsapp_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS whatsapp_consent_source text,
  ADD COLUMN IF NOT EXISTS marketing_opt_out_at timestamptz,
  ADD COLUMN IF NOT EXISTS profile_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_campaign_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS total_orders_cached integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_spend_cached numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_purchase_at timestamptz;

-- Reject future Dates of Birth at database constraint level
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'customers_dob_not_future_chk'
      AND conrelid = 'public.customers'::regclass
  ) THEN
    ALTER TABLE public.customers
      ADD CONSTRAINT customers_dob_not_future_chk
      CHECK (date_of_birth IS NULL OR date_of_birth <= CURRENT_DATE);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'customers_partner_dob_not_future_chk'
      AND conrelid = 'public.customers'::regclass
  ) THEN
    ALTER TABLE public.customers
      ADD CONSTRAINT customers_partner_dob_not_future_chk
      CHECK (partner_birthday IS NULL OR partner_birthday <= CURRENT_DATE);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'customers_preferred_categories_array_chk'
      AND conrelid = 'public.customers'::regclass
  ) THEN
    ALTER TABLE public.customers
      ADD CONSTRAINT customers_preferred_categories_array_chk
      CHECK (jsonb_typeof(preferred_gift_categories) = 'array');
  END IF;
END $$;

-- Fast month/day indexes for daily IST birthday & anniversary detection
CREATE INDEX IF NOT EXISTS idx_customers_dob_month_day
  ON public.customers (
    (EXTRACT(MONTH FROM date_of_birth)::int),
    (EXTRACT(DAY FROM date_of_birth)::int)
  )
  WHERE date_of_birth IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_customers_anniv_month_day
  ON public.customers (
    (EXTRACT(MONTH FROM wedding_anniversary)::int),
    (EXTRACT(DAY FROM wedding_anniversary)::int)
  )
  WHERE wedding_anniversary IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_customers_partner_dob_month_day
  ON public.customers (
    (EXTRACT(MONTH FROM partner_birthday)::int),
    (EXTRACT(DAY FROM partner_birthday)::int)
  )
  WHERE partner_birthday IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_customers_marketing_consent
  ON public.customers (whatsapp_marketing_consent)
  WHERE whatsapp_marketing_consent = true;

-- -----------------------------------------------------------------------------
-- 2. public.occasions — Configurable Personal, Festival & Gifting Calendar
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.occasions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('personal', 'festival', 'gifting')),
  recurrence_type text NOT NULL CHECK (
    recurrence_type IN ('fixed_annual', 'lunar_configurable', 'personal_field', 'custom_date', 'seasonal')
  ),
  month integer CHECK (month IS NULL OR (month >= 1 AND month <= 12)),
  day integer CHECK (day IS NULL OR (day >= 1 AND day <= 31)),
  occasion_date date,
  year integer CHECK (year IS NULL OR (year >= 2024 AND year <= 2100)),
  personal_field text CHECK (
    personal_field IS NULL OR personal_field IN ('date_of_birth', 'wedding_anniversary', 'partner_birthday', 'custom')
  ),
  default_advance_days jsonb NOT NULL DEFAULT '[3]'::jsonb CHECK (jsonb_typeof(default_advance_days) = 'array'),
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_occasions_category_active
  ON public.occasions (category, is_active);

CREATE INDEX IF NOT EXISTS idx_occasions_month_day
  ON public.occasions (month, day)
  WHERE month IS NOT NULL AND day IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_occasions_date
  ON public.occasions (occasion_date)
  WHERE occasion_date IS NOT NULL;

DROP TRIGGER IF EXISTS trg_occasions_updated_at ON public.occasions;
CREATE TRIGGER trg_occasions_updated_at
  BEFORE UPDATE ON public.occasions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. public.customer_occasions — Customer's Custom Important Special Dates
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_occasions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(trim(label)) BETWEEN 2 AND 100),
  relation text NOT NULL DEFAULT '' CHECK (char_length(relation) <= 80),
  occasion_type text NOT NULL DEFAULT 'custom' CHECK (
    occasion_type IN ('birthday', 'anniversary', 'wedding', 'graduation', 'housewarming', 'baby_shower', 'custom')
  ),
  occasion_date date NOT NULL,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 300),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customer_occasions_customer
  ON public.customer_occasions (customer_id, is_active);

CREATE INDEX IF NOT EXISTS idx_customer_occasions_month_day
  ON public.customer_occasions (
    (EXTRACT(MONTH FROM occasion_date)::int),
    (EXTRACT(DAY FROM occasion_date)::int)
  )
  WHERE is_active = true;

DROP TRIGGER IF EXISTS trg_customer_occasions_updated_at ON public.customer_occasions;
CREATE TRIGGER trg_customer_occasions_updated_at
  BEFORE UPDATE ON public.customer_occasions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. public.occasion_campaigns — Admin-Configured Occasion Marketing Campaigns
--    (Internal discount rules stored securely; never exposed in WA messages)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.occasion_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 140),
  occasion_id uuid REFERENCES public.occasions(id) ON DELETE SET NULL,
  occasion_slug text,
  target_segment text NOT NULL DEFAULT 'all_consented' CHECK (
    target_segment IN (
      'all_consented',
      'new_customers',
      'returning_customers',
      'regular_customers',
      'high_value_customers',
      'inactive_90d_customers',
      'never_purchased_customers',
      'upcoming_birthdays',
      'upcoming_anniversaries',
      'festival_campaign_customers'
    )
  ),
  status text NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'scheduled', 'active', 'paused', 'completed')
  ),
  whatsapp_template_name text NOT NULL DEFAULT 'gift_gallery_occasion_surprise' CHECK (
    char_length(trim(whatsapp_template_name)) BETWEEN 2 AND 120
  ),
  whatsapp_template_language text NOT NULL DEFAULT 'en',
  message_preview text NOT NULL CHECK (char_length(trim(message_preview)) BETWEEN 10 AND 1000),
  advance_days jsonb NOT NULL DEFAULT '[3]'::jsonb CHECK (jsonb_typeof(advance_days) = 'array'),
  schedule_start_date date,
  schedule_end_date date,
  -- Internal offer parameters (admin-only; never included in WhatsApp copy)
  internal_discount_type text NOT NULL DEFAULT 'percentage' CHECK (
    internal_discount_type IN ('percentage', 'fixed')
  ),
  internal_discount_value numeric(10, 2) NOT NULL CHECK (internal_discount_value > 0),
  min_order_amount numeric(10, 2) NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
  max_discount_amount numeric(10, 2) CHECK (max_discount_amount IS NULL OR max_discount_amount > 0),
  eligible_category_slugs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(eligible_category_slugs) = 'array'),
  eligible_product_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(eligible_product_ids) = 'array'),
  offer_validity_days integer NOT NULL DEFAULT 7 CHECK (offer_validity_days BETWEEN 1 AND 365),
  max_redemptions_per_customer integer NOT NULL DEFAULT 1 CHECK (max_redemptions_per_customer BETWEEN 1 AND 20),
  allow_stacking boolean NOT NULL DEFAULT false,
  priority integer NOT NULL DEFAULT 10 CHECK (priority BETWEEN 1 AND 1000),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT occasion_campaigns_pct_cap_chk CHECK (
    internal_discount_type <> 'percentage' OR (internal_discount_value > 0 AND internal_discount_value <= 90)
  ),
  CONSTRAINT occasion_campaigns_schedule_range_chk CHECK (
    schedule_start_date IS NULL OR schedule_end_date IS NULL OR schedule_end_date >= schedule_start_date
  )
);

CREATE INDEX IF NOT EXISTS idx_occasion_campaigns_status
  ON public.occasion_campaigns (status, target_segment);

CREATE INDEX IF NOT EXISTS idx_occasion_campaigns_occasion
  ON public.occasion_campaigns (occasion_id);

DROP TRIGGER IF EXISTS trg_occasion_campaigns_updated_at ON public.occasion_campaigns;
CREATE TRIGGER trg_occasion_campaigns_updated_at
  BEFORE UPDATE ON public.occasion_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. public.personalized_offers — Server-Authoritative Customer Offer Records
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.personalized_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_code text NOT NULL UNIQUE DEFAULT ('GGS-' || upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 10))),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  campaign_id uuid REFERENCES public.occasion_campaigns(id) ON DELETE SET NULL,
  occasion_id uuid REFERENCES public.occasions(id) ON DELETE SET NULL,
  occasion_name text NOT NULL DEFAULT 'Special Occasion',
  occasion_year integer NOT NULL DEFAULT EXTRACT(YEAR FROM now())::int,
  internal_discount_type text NOT NULL CHECK (internal_discount_type IN ('percentage', 'fixed')),
  internal_discount_value numeric(10, 2) NOT NULL CHECK (internal_discount_value > 0),
  min_order_amount numeric(10, 2) NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
  max_discount_amount numeric(10, 2) CHECK (max_discount_amount IS NULL OR max_discount_amount > 0),
  eligible_category_slugs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(eligible_category_slugs) = 'array'),
  eligible_product_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(eligible_product_ids) = 'array'),
  allow_stacking boolean NOT NULL DEFAULT false,
  priority integer NOT NULL DEFAULT 10 CHECK (priority BETWEEN 1 AND 1000),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz NOT NULL,
  max_redemptions integer NOT NULL DEFAULT 1 CHECK (max_redemptions >= 1),
  redemption_count integer NOT NULL DEFAULT 0 CHECK (redemption_count >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'redeemed', 'expired', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT personalized_offers_window_chk CHECK (valid_until > valid_from),
  CONSTRAINT personalized_offers_redemption_bounds_chk CHECK (redemption_count <= max_redemptions),
  CONSTRAINT personalized_offers_pct_cap_chk CHECK (
    internal_discount_type <> 'percentage' OR (internal_discount_value > 0 AND internal_discount_value <= 90)
  )
);

-- Prevent duplicate automated offers for the same customer + campaign + occasion year
CREATE UNIQUE INDEX IF NOT EXISTS ux_personalized_offers_customer_campaign_year
  ON public.personalized_offers (customer_id, campaign_id, occasion_year)
  WHERE campaign_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_personalized_offers_customer_active
  ON public.personalized_offers (customer_id, status, valid_until);

DROP TRIGGER IF EXISTS trg_personalized_offers_updated_at ON public.personalized_offers;
CREATE TRIGGER trg_personalized_offers_updated_at
  BEFORE UPDATE ON public.personalized_offers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. public.offer_redemptions — Atomic Redemption & Payment Lifecycle Ledger
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.offer_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id uuid NOT NULL REFERENCES public.personalized_offers(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  order_id text NOT NULL,
  order_subtotal numeric(12, 2) NOT NULL CHECK (order_subtotal >= 0),
  discount_applied numeric(12, 2) NOT NULL CHECK (discount_applied >= 0),
  final_payable_amount numeric(12, 2) NOT NULL CHECK (final_payable_amount >= 0),
  status text NOT NULL DEFAULT 'reserved' CHECK (
    status IN ('reserved', 'redeemed', 'released', 'failed')
  ),
  reserved_at timestamptz NOT NULL DEFAULT now(),
  redeemed_at timestamptz,
  released_at timestamptz,
  release_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_offer_redemptions_offer_order
  ON public.offer_redemptions (offer_id, order_id);

CREATE INDEX IF NOT EXISTS idx_offer_redemptions_order_id
  ON public.offer_redemptions (order_id);

CREATE INDEX IF NOT EXISTS idx_offer_redemptions_customer
  ON public.offer_redemptions (customer_id, status);

DROP TRIGGER IF EXISTS trg_offer_redemptions_updated_at ON public.offer_redemptions;
CREATE TRIGGER trg_offer_redemptions_updated_at
  BEFORE UPDATE ON public.offer_redemptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. public.whatsapp_message_logs — Meta Cloud API Dispatch & Delivery Audit
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_message_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES public.occasion_campaigns(id) ON DELETE SET NULL,
  occasion_id uuid REFERENCES public.occasions(id) ON DELETE SET NULL,
  offer_id uuid REFERENCES public.personalized_offers(id) ON DELETE SET NULL,
  phone_e164 text NOT NULL,
  template_name text NOT NULL,
  occasion_date date NOT NULL,
  reminder_offset_days integer NOT NULL DEFAULT 0,
  dedupe_key text NOT NULL UNIQUE,
  meta_message_id text,
  status text NOT NULL DEFAULT 'queued' CHECK (
    status IN (
      'queued',
      'sent',
      'delivered',
      'read',
      'failed',
      'skipped_no_consent',
      'skipped_duplicate',
      'skipped_frequency_cap',
      'skipped_not_configured'
    )
  ),
  error_message text,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_logs_customer_sent
  ON public.whatsapp_message_logs (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_logs_campaign_status
  ON public.whatsapp_message_logs (campaign_id, status);

CREATE INDEX IF NOT EXISTS idx_whatsapp_logs_meta_msg_id
  ON public.whatsapp_message_logs (meta_message_id)
  WHERE meta_message_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_whatsapp_message_logs_updated_at ON public.whatsapp_message_logs;
CREATE TRIGGER trg_whatsapp_message_logs_updated_at
  BEFORE UPDATE ON public.whatsapp_message_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 8. public.campaign_settings — Global Marketing Automation Settings (Singleton)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.campaign_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  daily_run_hour_ist integer NOT NULL DEFAULT 9 CHECK (daily_run_hour_ist BETWEEN 0 AND 23),
  max_messages_per_customer_per_week integer NOT NULL DEFAULT 2 CHECK (max_messages_per_customer_per_week BETWEEN 1 AND 14),
  default_priority_mode text NOT NULL DEFAULT 'highest_discount' CHECK (
    default_priority_mode IN ('highest_discount', 'explicit_priority', 'soonest_expiry')
  ),
  stacking_enabled_globally boolean NOT NULL DEFAULT false,
  whatsapp_automation_enabled boolean NOT NULL DEFAULT false,
  opt_out_keywords jsonb NOT NULL DEFAULT '["STOP","UNSUBSCRIBE","OPT OUT","OPTOUT"]'::jsonb,
  last_daily_run_at timestamptz,
  last_daily_run_summary jsonb,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.campaign_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_campaign_settings_updated_at ON public.campaign_settings;
CREATE TRIGGER trg_campaign_settings_updated_at
  BEFORE UPDATE ON public.campaign_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 9. Atomic Offer Reservation, Finalization & Release RPCs (service_role only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reserve_personalized_offer(
  p_offer_id uuid,
  p_customer_id uuid,
  p_order_id text,
  p_order_subtotal numeric,
  p_discount_applied numeric,
  p_final_payable_amount numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_offer public.personalized_offers%ROWTYPE;
  v_existing public.offer_redemptions%ROWTYPE;
  v_reserved_count integer;
  v_redemption_id uuid;
BEGIN
  SELECT * INTO v_offer
  FROM public.personalized_offers
  WHERE id = p_offer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Offer not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_offer.customer_id <> p_customer_id THEN
    RAISE EXCEPTION 'Offer does not belong to this customer' USING ERRCODE = 'P0001';
  END IF;

  -- Idempotent return if already reserved/redeemed for this exact order
  SELECT * INTO v_existing
  FROM public.offer_redemptions
  WHERE offer_id = p_offer_id AND order_id = p_order_id;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'redemption_id', v_existing.id,
      'status', v_existing.status,
      'already_existed', true
    );
  END IF;

  IF v_offer.status <> 'active' THEN
    RAISE EXCEPTION 'Offer is no longer active (status: %)', v_offer.status USING ERRCODE = 'P0001';
  END IF;

  IF now() < v_offer.valid_from OR now() > v_offer.valid_until THEN
    UPDATE public.personalized_offers
      SET status = 'expired'
      WHERE id = p_offer_id AND now() > valid_until;
    RAISE EXCEPTION 'Offer has expired or is not yet valid' USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*) INTO v_reserved_count
  FROM public.offer_redemptions
  WHERE offer_id = p_offer_id AND status = 'reserved';

  IF (v_offer.redemption_count + v_reserved_count) >= v_offer.max_redemptions THEN
    RAISE EXCEPTION 'Offer redemption limit has been reached' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.offer_redemptions (
    offer_id,
    customer_id,
    order_id,
    order_subtotal,
    discount_applied,
    final_payable_amount,
    status
  ) VALUES (
    p_offer_id,
    p_customer_id,
    p_order_id,
    p_order_subtotal,
    p_discount_applied,
    p_final_payable_amount,
    'reserved'
  )
  RETURNING id INTO v_redemption_id;

  RETURN jsonb_build_object(
    'redemption_id', v_redemption_id,
    'status', 'reserved',
    'already_existed', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_offer_redemption(
  p_order_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec public.offer_redemptions%ROWTYPE;
  v_offer public.personalized_offers%ROWTYPE;
  v_finalized_count integer := 0;
BEGIN
  FOR v_rec IN
    SELECT * FROM public.offer_redemptions
    WHERE order_id = p_order_id AND status = 'reserved'
    FOR UPDATE
  LOOP
    SELECT * INTO v_offer
    FROM public.personalized_offers
    WHERE id = v_rec.offer_id
    FOR UPDATE;

    IF FOUND AND v_offer.redemption_count < v_offer.max_redemptions THEN
      UPDATE public.offer_redemptions
      SET status = 'redeemed', redeemed_at = now()
      WHERE id = v_rec.id;

      UPDATE public.personalized_offers
      SET
        redemption_count = redemption_count + 1,
        status = CASE
          WHEN (redemption_count + 1) >= max_redemptions THEN 'redeemed'
          ELSE status
        END
      WHERE id = v_offer.id;

      v_finalized_count := v_finalized_count + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('order_id', p_order_id, 'finalized_count', v_finalized_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.release_offer_redemption(
  p_order_id text,
  p_reason text DEFAULT 'payment_failed_or_cancelled'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_released_count integer := 0;
BEGIN
  UPDATE public.offer_redemptions
  SET
    status = CASE WHEN p_reason = 'payment_failed' THEN 'failed' ELSE 'released' END,
    released_at = now(),
    release_reason = left(coalesce(p_reason, 'released'), 200)
  WHERE order_id = p_order_id
    AND status = 'reserved';

  GET DIAGNOSTICS v_released_count = ROW_COUNT;

  RETURN jsonb_build_object('order_id', p_order_id, 'released_count', v_released_count);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_personalized_offer(uuid, uuid, text, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_personalized_offer(uuid, uuid, text, numeric, numeric, numeric) TO service_role;

REVOKE ALL ON FUNCTION public.finalize_offer_redemption(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_offer_redemption(text) TO service_role;

REVOKE ALL ON FUNCTION public.release_offer_redemption(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_offer_redemption(text, text) TO service_role;

-- -----------------------------------------------------------------------------
-- 10. Row-Level Security (RLS) Policies — Strict Least Privilege
--     NOTE: Internal offer rules, campaigns, WA logs, and customer DOB/PII
--     are NEVER publicly readable. Admin access uses public.is_active_admin().
-- -----------------------------------------------------------------------------
ALTER TABLE public.occasions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_occasions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.occasion_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personalized_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offer_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_message_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_settings ENABLE ROW LEVEL SECURITY;

-- Occasions: Active occasions readable by authenticated users; full CRUD by active admins
DROP POLICY IF EXISTS occasions_admin_all ON public.occasions;
CREATE POLICY occasions_admin_all ON public.occasions
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS occasions_auth_select_active ON public.occasions;
CREATE POLICY occasions_auth_select_active ON public.occasions
  FOR SELECT TO authenticated
  USING (is_active = true);

-- Customer occasions: Owner (via auth_user_id) or active admin only
DROP POLICY IF EXISTS customer_occasions_owner_all ON public.customer_occasions;
CREATE POLICY customer_occasions_owner_all ON public.customer_occasions
  FOR ALL TO authenticated
  USING (
    public.is_active_admin() OR
    EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.id = customer_occasions.customer_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    public.is_active_admin() OR
    EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.id = customer_occasions.customer_id
        AND c.auth_user_id = auth.uid()
    )
  );

-- Occasion campaigns: Active admins ONLY (contains internal discount rules)
DROP POLICY IF EXISTS occasion_campaigns_admin_only ON public.occasion_campaigns;
CREATE POLICY occasion_campaigns_admin_only ON public.occasion_campaigns
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- Personalized offers: Active admins ONLY via client SDK (customers evaluate via server-side API only!)
DROP POLICY IF EXISTS personalized_offers_admin_only ON public.personalized_offers;
CREATE POLICY personalized_offers_admin_only ON public.personalized_offers
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- Offer redemptions: Active admins ONLY via client SDK (server-side API mediates checkout)
DROP POLICY IF EXISTS offer_redemptions_admin_only ON public.offer_redemptions;
CREATE POLICY offer_redemptions_admin_only ON public.offer_redemptions
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- WhatsApp message logs: Active admins ONLY
DROP POLICY IF EXISTS whatsapp_message_logs_admin_only ON public.whatsapp_message_logs;
CREATE POLICY whatsapp_message_logs_admin_only ON public.whatsapp_message_logs
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- Campaign settings: Active admins ONLY
DROP POLICY IF EXISTS campaign_settings_admin_only ON public.campaign_settings;
CREATE POLICY campaign_settings_admin_only ON public.campaign_settings
  FOR ALL TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- -----------------------------------------------------------------------------
-- 11. Seed Configurable Occasion Calendar (Personal, Festivals 2026-2027, Gifting)
-- -----------------------------------------------------------------------------
INSERT INTO public.occasions (slug, name, category, recurrence_type, month, day, occasion_date, year, personal_field, default_advance_days, description)
VALUES
  -- Personal Occasions
  ('customer-birthday', 'Customer Birthday', 'personal', 'personal_field', NULL, NULL, NULL, NULL, 'date_of_birth', '[3]'::jsonb, 'Customer personal birthday detected from mandatory DOB'),
  ('wedding-anniversary', 'Wedding Anniversary', 'personal', 'personal_field', NULL, NULL, NULL, NULL, 'wedding_anniversary', '[3]'::jsonb, 'Customer wedding anniversary'),
  ('partner-birthday', 'Partner''s Birthday', 'personal', 'personal_field', NULL, NULL, NULL, NULL, 'partner_birthday', '[7]'::jsonb, 'Customer partner''s birthday'),
  ('custom-special-date', 'Custom Special Date', 'personal', 'custom_date', NULL, NULL, NULL, NULL, 'custom', '[3]'::jsonb, 'Customer-saved family or milestone date'),

  -- Fixed-Date Festival & Celebration Occasions
  ('new-year', 'New Year', 'festival', 'fixed_annual', 1, 1, NULL, NULL, NULL, '[3]'::jsonb, 'New Year gifting celebration'),
  ('rose-day', 'Rose Day', 'festival', 'fixed_annual', 2, 7, NULL, NULL, NULL, '[3]'::jsonb, 'Valentine''s Week — Rose Day'),
  ('chocolate-day', 'Chocolate Day', 'festival', 'fixed_annual', 2, 9, NULL, NULL, NULL, '[3]'::jsonb, 'Valentine''s Week — Chocolate Day'),
  ('valentines-day', 'Valentine''s Day', 'festival', 'fixed_annual', 2, 14, NULL, NULL, NULL, '[7]'::jsonb, 'Valentine''s Day romantic gifting'),
  ('womens-day', 'International Women''s Day', 'festival', 'fixed_annual', 3, 8, NULL, NULL, NULL, '[3]'::jsonb, 'Celebrating women with curated gifts'),
  ('christmas', 'Christmas', 'festival', 'fixed_annual', 12, 25, NULL, NULL, NULL, '[7]'::jsonb, 'Christmas festive gifting'),

  -- Lunar / Yearly Configurable Indian & International Festivals (2026 defaults — editable yearly in Admin)
  ('holi', 'Holi', 'festival', 'lunar_configurable', 3, 4, '2026-03-04', 2026, NULL, '[3]'::jsonb, 'Festival of colours (update date yearly)'),
  ('eid-ul-fitr', 'Eid-ul-Fitr', 'festival', 'lunar_configurable', 3, 20, '2026-03-20', 2026, NULL, '[3]'::jsonb, 'Eid festive gifting (lunar date — update yearly)'),
  ('mothers-day', 'Mother''s Day', 'festival', 'lunar_configurable', 5, 10, '2026-05-10', 2026, NULL, '[7]'::jsonb, 'Second Sunday of May (update date yearly)'),
  ('fathers-day', 'Father''s Day', 'festival', 'lunar_configurable', 6, 21, '2026-06-21', 2026, NULL, '[7]'::jsonb, 'Third Sunday of June (update date yearly)'),
  ('friendship-day', 'Friendship Day', 'festival', 'lunar_configurable', 8, 2, '2026-08-02', 2026, NULL, '[3]'::jsonb, 'First Sunday of August (update date yearly)'),
  ('raksha-bandhan', 'Raksha Bandhan', 'festival', 'lunar_configurable', 8, 28, '2026-08-28', 2026, NULL, '[7]'::jsonb, 'Raksha Bandhan sibling gifting (update date yearly)'),
  ('ganesh-chaturthi', 'Ganesh Chaturthi', 'festival', 'lunar_configurable', 9, 14, '2026-09-14', 2026, NULL, '[3]'::jsonb, 'Ganesh Chaturthi auspicious gifting (update date yearly)'),
  ('navratri', 'Navratri', 'festival', 'lunar_configurable', 10, 11, '2026-10-11', 2026, NULL, '[3]'::jsonb, 'Navratri festive season (update date yearly)'),
  ('karwa-chauth', 'Karwa Chauth', 'festival', 'lunar_configurable', 10, 29, '2026-10-29', 2026, NULL, '[3]'::jsonb, 'Karwa Chauth gifting (update date yearly)'),
  ('dhanteras', 'Dhanteras', 'festival', 'lunar_configurable', 11, 6, '2026-11-06', 2026, NULL, '[3]'::jsonb, 'Dhanteras auspicious silver & decor gifting (update date yearly)'),
  ('diwali', 'Diwali', 'festival', 'lunar_configurable', 11, 8, '2026-11-08', 2026, NULL, '[7]'::jsonb, 'Diwali grand festive gifting (update date yearly)'),
  ('bhai-dooj', 'Bhai Dooj', 'festival', 'lunar_configurable', 11, 10, '2026-11-10', 2026, NULL, '[3]'::jsonb, 'Bhai Dooj gifting (update date yearly)'),

  -- Special Gifting Occasions
  ('wedding-season', 'Wedding Season', 'gifting', 'seasonal', 11, 15, '2026-11-15', 2026, NULL, '[7]'::jsonb, 'Indian wedding gifting season'),
  ('engagement-season', 'Engagement Season', 'gifting', 'seasonal', 11, 20, '2026-11-20', 2026, NULL, '[7]'::jsonb, 'Engagement hampers & keepsakes'),
  ('baby-shower', 'Baby Shower', 'gifting', 'seasonal', NULL, NULL, NULL, NULL, NULL, '[3]'::jsonb, 'Baby shower celebration gifting'),
  ('newborn-celebrations', 'Newborn Celebrations', 'gifting', 'seasonal', NULL, NULL, NULL, NULL, NULL, '[3]'::jsonb, 'Welcome baby curated hampers'),
  ('graduation', 'Graduation', 'gifting', 'seasonal', 5, 25, '2026-05-25', 2026, NULL, '[3]'::jsonb, 'Graduation milestone gifts'),
  ('housewarming', 'Housewarming', 'gifting', 'seasonal', NULL, NULL, NULL, NULL, NULL, '[3]'::jsonb, 'Griha Pravesh & home decor gifts')
ON CONFLICT (slug) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 12. Daily 9:00 AM IST Scheduling via pg_cron (03:30 UTC = 09:00 AM IST)
--     Safe no-op if pg_cron / pg_net are not yet enabled in the project.
--     After enabling pg_cron + pg_net and deploying the Edge Function
--     `daily-occasion-marketing`, set Vault secrets `project_url` and
--     `marketing_cron_secret` or run the schedule snippet below.
-- -----------------------------------------------------------------------------
/*
SELECT cron.schedule(
  'gift-gallery-daily-occasion-marketing-9am-ist',
  '30 3 * * *',
  $$
  SELECT net.http_post(
    url := 'https://<YOUR-SUPABASE-PROJECT-REF>.supabase.co/functions/v1/daily-occasion-marketing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', '<YOUR-MARKETING-CRON-SECRET>'
    ),
    body := jsonb_build_object('source', 'pg_cron', 'timezone', 'Asia/Kolkata')
  );
  $$
);
*/
