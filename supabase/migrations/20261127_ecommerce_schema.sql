-- ============================================================================
-- Gift Gallery — Hardened E-Commerce Database Migration (Additive & Idempotent)
-- Target: Existing Supabase public schema
-- Preserves existing `public.products` and `public.booking_appointments` tables & data.
-- Payment methods: Strictly COD and UPI (No Stripe). Delivery charges: ₹0.
--
-- Security design:
--   * Products & active categories: Public read; admin-only write.
--   * Orders, order_items, payments, order_status_history:
--       - Customers have SELECT-only access to their own records.
--       - ZERO direct customer INSERT / UPDATE / DELETE policies on orders,
--         order_items, payments, or order_status_history.
--       - All customer checkouts run through the backend API -> transactional
--         `public.create_ecommerce_order(...)` RPC (granted ONLY to service_role),
--         which fetches authoritative prices & stock from `public.products`.
--       - Defense-in-depth SECURITY INVOKER triggers inspect the real request role
--         (`auth.role()` / `session_user`) so non-admin callers can never tamper
--         with sensitive customer fields, order totals, or payment statuses.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Shared trigger helper with fixed search_path
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. ADMIN MANAGEMENT
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  email text NOT NULL UNIQUE CHECK (char_length(trim(email)) BETWEEN 5 AND 180),
  full_name text NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 120),
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('super_admin', 'admin', 'staff')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_users_email_lower
  ON public.admin_users (lower(email));

DROP TRIGGER IF EXISTS trg_admin_users_updated_at ON public.admin_users;
CREATE TRIGGER trg_admin_users_updated_at
  BEFORE UPDATE ON public.admin_users
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Verifies whether the current Supabase Auth user is an active, email-confirmed admin.
-- If `auth_user_id` is linked, requires an exact UUID match + confirmed email.
-- Before first-time linking (`auth_user_id IS NULL`), requires a confirmed email match.
CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users a
    JOIN auth.users u ON u.id = auth.uid()
    WHERE a.is_active = true
      AND auth.uid() IS NOT NULL
      AND u.email_confirmed_at IS NOT NULL
      AND (
        (a.auth_user_id IS NOT NULL AND a.auth_user_id = u.id)
        OR (a.auth_user_id IS NULL AND lower(u.email) = lower(a.email))
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users a
    JOIN auth.users u ON u.id = auth.uid()
    WHERE a.is_active = true
      AND a.role = 'super_admin'
      AND auth.uid() IS NOT NULL
      AND u.email_confirmed_at IS NOT NULL
      AND (
        (a.auth_user_id IS NOT NULL AND a.auth_user_id = u.id)
        OR (a.auth_user_id IS NULL AND lower(u.email) = lower(a.email))
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read admin_users" ON public.admin_users;
CREATE POLICY "Admins can read admin_users"
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Super admins can manage admin_users" ON public.admin_users;
CREATE POLICY "Super admins can manage admin_users"
  ON public.admin_users
  FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- Seed the verified store co-owner accounts (idempotent).
-- Additional staff/admins can be added later by the super_admin once their emails are verified.
INSERT INTO public.admin_users (email, full_name, role, is_active)
VALUES
  ('mindinminutes8@gmail.com', 'Gift Gallery Owner', 'super_admin', true),
  ('narpatrock13@gmail.com', 'Gift Gallery Shop Owner', 'super_admin', true)
ON CONFLICT (email) DO UPDATE
SET
  is_active = true,
  role = 'super_admin';

-- If this owner already has a confirmed Supabase Auth user, link `auth_user_id` automatically.
UPDATE public.admin_users a
SET auth_user_id = u.id
FROM auth.users u
WHERE a.auth_user_id IS NULL
  AND u.email_confirmed_at IS NOT NULL
  AND lower(u.email) = lower(a.email);

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_email text NOT NULL CHECK (char_length(trim(actor_email)) BETWEEN 3 AND 180),
  action text NOT NULL CHECK (char_length(trim(action)) BETWEEN 2 AND 100),
  entity_type text NOT NULL CHECK (char_length(trim(entity_type)) BETWEEN 2 AND 60),
  entity_id text NOT NULL CHECK (char_length(trim(entity_id)) BETWEEN 1 AND 128),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_entity
  ON public.admin_audit_logs (entity_type, entity_id, created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read audit logs" ON public.admin_audit_logs;
CREATE POLICY "Admins can read audit logs"
  ON public.admin_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can append audit logs" ON public.admin_audit_logs;
CREATE POLICY "Admins can append audit logs"
  ON public.admin_audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 2. PRODUCT CATEGORIES & SAFE ADDITIVE ENHANCEMENTS ON EXISTING `products`
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.product_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  parent_id uuid REFERENCES public.product_categories(id) ON DELETE SET NULL,
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  image_url text NOT NULL DEFAULT '' CHECK (char_length(image_url) <= 2048),
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_categories_parent
  ON public.product_categories (parent_id, display_order);

CREATE INDEX IF NOT EXISTS idx_product_categories_active_order
  ON public.product_categories (is_active, display_order);

DROP TRIGGER IF EXISTS trg_product_categories_updated_at ON public.product_categories;
CREATE TRIGGER trg_product_categories_updated_at
  BEFORE UPDATE ON public.product_categories
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read active categories" ON public.product_categories;
CREATE POLICY "Public can read active categories"
  ON public.product_categories
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admins can manage categories" ON public.product_categories;
CREATE POLICY "Admins can manage categories"
  ON public.product_categories
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- Defensive additive columns on existing `public.products` table:
-- Verifies every column referenced by indexes, checkout RPC, or policies exists
-- without dropping, recreating, or modifying any existing rows.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sku text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS price numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stock integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_bestseller boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_personalized boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS category_slug text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS subcategory_slug text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS image text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS images jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.product_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS subcategory_id uuid REFERENCES public.product_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS specifications jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_products_category_id
  ON public.products (category_id);

CREATE INDEX IF NOT EXISTS idx_products_subcategory_id
  ON public.products (subcategory_id);

CREATE INDEX IF NOT EXISTS idx_products_featured_active
  ON public.products (is_featured, status)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_products_bestseller_active
  ON public.products (is_bestseller, status)
  WHERE status = 'active';

-- Ensure anon and authenticated roles have table-level read privileges governed by RLS policies
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON TABLE public.products TO anon, authenticated;
GRANT SELECT ON TABLE public.product_categories TO anon, authenticated;

-- Keep existing public read policy on `public.products` and add admin full-management policy
DROP POLICY IF EXISTS "Admins can manage products" ON public.products;
CREATE POLICY "Admins can manage products"
  ON public.products
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- Keep existing `public.booking_appointments` intact and allow active admins to manage it
DROP POLICY IF EXISTS "Admins can manage booking appointments" ON public.booking_appointments;
CREATE POLICY "Admins can manage booking appointments"
  ON public.booking_appointments
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- Seed Gift Gallery main categories (idempotent)
INSERT INTO public.product_categories (name, slug, description, image_url, display_order)
VALUES
  ('Birthday Gifts', 'birthday-gifts', 'Celebrate birthdays with thoughtful, memorable gifts designed to bring a smile.', '/assets/images/category_birthday_1794042640841.jpg', 1),
  ('Books & Stationery', 'books-stationery', 'Inspire young readers, artists, and writers with story books, drawing kits, and fine stationery.', '/assets/images/cat_books_stationery_1794733976445.jpg', 2),
  ('Anniversary & Romantic', 'anniversary-romantic', 'Cherish love and milestones with romantic gifts and timeless keepsakes.', '/assets/images/category_anniversary_1794042667332.jpg', 3),
  ('Wedding Gifts', 'wedding-gifts', 'Bless newly-weds with prestigious gifts, elegant dinnerware, and luxury hampers.', '/assets/images/category_wedding_1794042640507.jpg', 4),
  ('Festival Gifts', 'festival-gifts', 'Honor cultural celebrations with sacred idols, dry fruits, and festive lights.', '/assets/images/cat_spiritual_gifts_1794077854266.jpg', 5),
  ('Baby & Kids', 'baby-kids', 'Gentle, delightful presents for newborns, baby showers, and growing kids.', '/assets/images/category_baby_shower_1794042666833.jpg', 6),
  ('Personalized Gifts', 'personalized', 'Add a personal touch to your gifts with custom names, engravings, and photos.', '/assets/images/cat_personalized_1794043455837.jpg', 7),
  ('Corporate Gifts', 'corporate-gifts', 'Elevate business relationships with executive gifts and custom employee kits.', '/assets/images/cat_corporate_1794043455535.jpg', 8),
  ('Gift Hampers & Combos', 'hampers', 'Curated gift hampers combining artisanal sweets, premium goods, and treats.', '/assets/images/cat_hampers_1794043455217.jpg', 9),
  ('Home Decor', 'home-decor', 'Aesthetic pieces to transform any living space into a warm, stylish haven.', '/assets/images/cat_home_decor_1794043455846.jpg', 10),
  ('Kitchen & Dining', 'kitchen-dining', 'Elevate everyday dining with insulated water bottles, copper drinkware, ceramic mugs, and curated kitchen gifts.', '/assets/images/cat_kitchen_dining_1794764947481.jpg', 11)
ON CONFLICT (slug) DO NOTHING;

-- Seed subcategories (idempotent)
INSERT INTO public.product_categories (name, slug, parent_id, display_order)
SELECT v.name, v.slug, p.id, v.ord
FROM (
  VALUES
    ('For Him', 'for-him', 'birthday-gifts', 1),
    ('For Her', 'for-her', 'birthday-gifts', 2),
    ('For Kids', 'for-kids', 'birthday-gifts', 3),
    ('Photo Gifts', 'birthday-photo-gifts', 'birthday-gifts', 4),
    ('Surprise Hampers', 'birthday-hampers', 'birthday-gifts', 5),
    ('Story Books', 'story-books', 'books-stationery', 1),
    ('Pencils', 'pencils', 'books-stationery', 2),
    ('Sketch Pens', 'sketch-pens', 'books-stationery', 3),
    ('Oil Pastels', 'oil-pastels', 'books-stationery', 4),
    ('Notebooks & Diaries', 'notebooks-diaries', 'books-stationery', 5),
    ('Drawing & Coloring Books', 'drawing-coloring-books', 'books-stationery', 6),
    ('Crayons & Color Pencils', 'crayons-color-pencils', 'books-stationery', 7),
    ('Watercolors & Paint Sets', 'watercolors-paints', 'books-stationery', 8),
    ('Gel Pens & Markers', 'pens-markers', 'books-stationery', 9),
    ('Erasers, Sharpeners & Rulers', 'erasers-sharpeners', 'books-stationery', 10),
    ('Geometry & Art Kits', 'geometry-art-kits', 'books-stationery', 11),
    ('Stickers & Craft Supplies', 'stickers-craft', 'books-stationery', 12),
    ('Art & Craft Supplies', 'art-craft-supplies', 'books-stationery', 13),
    ('For Wife', 'for-wife', 'anniversary-romantic', 1),
    ('For Husband', 'for-husband', 'anniversary-romantic', 2),
    ('Couple Watches', 'couple-watches', 'anniversary-romantic', 3),
    ('Romantic Hampers', 'romantic-hampers', 'anniversary-romantic', 4),
    ('Gold & Jewelry', 'gold-jewelry', 'anniversary-romantic', 5),
    ('Preserved Roses', 'preserved-roses', 'anniversary-romantic', 6),
    ('Bride & Groom Gifts', 'bride-groom', 'wedding-gifts', 1),
    ('Luxury Dinnerware', 'dinnerware', 'wedding-gifts', 2),
    ('Silver & Gold Keepsakes', 'silver-gold', 'wedding-gifts', 3),
    ('Wedding Hampers', 'wedding-hampers', 'wedding-gifts', 4),
    ('Custom Name Plates', 'wedding-name-plates', 'wedding-gifts', 5),
    ('Return Gifts', 'return-gifts', 'wedding-gifts', 6),
    ('Diwali Hampers', 'diwali-hampers', 'festival-gifts', 1),
    ('Gourmet Sweets & Dry Fruits', 'sweets-dry-fruits', 'festival-gifts', 2),
    ('Puja Essentials & Idols', 'puja-idols', 'festival-gifts', 3),
    ('Festive Candles & Diyas', 'diyas-candles', 'festival-gifts', 4),
    ('Silver Coins & Bars', 'silver-coins', 'festival-gifts', 5),
    ('New Year & Holiday Gifts', 'new-year-christmas', 'festival-gifts', 6),
    ('Baby Shower Hampers', 'baby-shower', 'baby-kids', 1),
    ('Plush Soft Toys', 'soft-toys', 'baby-kids', 2),
    ('Educational Toys', 'educational-games', 'baby-kids', 3),
    ('Personalized Baby Keepsakes', 'baby-keepsakes', 'baby-kids', 4),
    ('Baby Care Sets', 'baby-care-sets', 'baby-kids', 5),
    ('Kids Room Decor', 'kids-decor', 'baby-kids', 6),
    ('Mugs', 'mugs', 'personalized', 1),
    ('Photo Frames', 'photo-frames', 'personalized', 2),
    ('Cushions', 'cushions', 'personalized', 3),
    ('Name Plates', 'name-plates', 'personalized', 4),
    ('Keychains', 'keychains', 'personalized', 5),
    ('Photo Calendars', 'photo-calendars', 'personalized', 6),
    ('Engraved Accessories', 'engraved-accessories', 'personalized', 7),
    ('Executive Leather Goods', 'leather-goods', 'corporate-gifts', 1),
    ('Branded Tech Accessories', 'tech-accessories', 'corporate-gifts', 2),
    ('Desk Organizers & Diaries', 'desk-organizers', 'corporate-gifts', 3),
    ('Welcome Kits', 'welcome-kits', 'corporate-gifts', 4),
    ('Premium Pen Sets', 'premium-pens', 'corporate-gifts', 5),
    ('Client Appreciation Hampers', 'client-hampers', 'corporate-gifts', 6),
    ('Gourmet Food Hampers', 'gourmet-hampers', 'hampers', 1),
    ('Self Care & Spa Combos', 'spa-combos', 'hampers', 2),
    ('Tea & Coffee Collections', 'tea-coffee-combos', 'hampers', 3),
    ('Luxury Chocolate Boxes', 'chocolate-boxes', 'hampers', 4),
    ('Celebration Gift Boxes', 'celebration-boxes', 'hampers', 5),
    ('Dry Fruit Hampers', 'dry-fruit-hampers', 'hampers', 6),
    ('Scented Candles & Diffusers', 'candles-diffusers', 'home-decor', 1),
    ('Wall Art & Clocks', 'wall-art', 'home-decor', 2),
    ('Ceramic & Brass Vases', 'vases', 'home-decor', 3),
    ('Table Lamps & Lighting', 'table-lamps', 'home-decor', 4),
    ('Decorative Accents', 'decorative-accents', 'home-decor', 5),
    ('Indoor Planters', 'planters', 'home-decor', 6),
    ('Water Bottles & Hydration', 'water-bottles-hydration', 'kitchen-dining', 1),
    ('Thermos & Insulated Flasks', 'thermos-flasks', 'kitchen-dining', 2),
    ('Copper & Brass Drinkware', 'copper-drinkware', 'kitchen-dining', 3),
    ('Coffee Mugs & Tea Sets', 'coffee-mugs-tea-sets', 'kitchen-dining', 4),
    ('Lunch Boxes & Tiffins', 'lunch-boxes-tiffins', 'kitchen-dining', 5),
    ('Serveware & Bowls', 'serveware-bowls', 'kitchen-dining', 6),
    ('Glassware & Carafes', 'glassware-carafes', 'kitchen-dining', 7),
    ('Kitchen Storage & Jars', 'kitchen-storage-jars', 'kitchen-dining', 8),
    ('Coasters & Table Mats', 'coasters-table-mats', 'kitchen-dining', 9),
    ('Dining Gift Sets', 'dining-gift-sets', 'kitchen-dining', 10)
) AS v(name, slug, parent_slug, ord)
JOIN public.product_categories p ON p.slug = v.parent_slug
ON CONFLICT (slug) DO NOTHING;

-- Nested child subcategory: Art & Craft Supplies > Kids' Art Sets & Kits
INSERT INTO public.product_categories (name, slug, parent_id, display_order)
SELECT 'Kids'' Art Sets & Kits', 'kids-art-sets-kits', p.id, 1
FROM public.product_categories p
WHERE p.slug = 'art-craft-supplies'
ON CONFLICT (slug) DO NOTHING;

-- ============================================================================
-- 3. CUSTOMERS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  external_uid text UNIQUE,
  email text NOT NULL UNIQUE CHECK (char_length(trim(email)) BETWEEN 5 AND 180),
  full_name text NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 120),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  address_line text NOT NULL DEFAULT '' CHECK (char_length(address_line) <= 300),
  city text NOT NULL DEFAULT '' CHECK (char_length(city) <= 100),
  state text NOT NULL DEFAULT '' CHECK (char_length(state) <= 100),
  pincode text NOT NULL DEFAULT '' CHECK (char_length(pincode) <= 12),
  loyalty_points integer NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
  lifetime_points_earned integer NOT NULL DEFAULT 0 CHECK (lifetime_points_earned >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_email_lower
  ON public.customers (lower(email));

CREATE INDEX IF NOT EXISTS idx_customers_external_uid
  ON public.customers (external_uid)
  WHERE external_uid IS NOT NULL;

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- SECURITY INVOKER guard: inspects actual Supabase request role (`auth.role()`)
-- so customers can NEVER modify loyalty balances, email, auth_user_id, or external_uid.
CREATE OR REPLACE FUNCTION public.guard_customer_sensitive_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := COALESCE(
    NULLIF(auth.role(), ''),
    CASE
      WHEN current_setting('role', true) = 'service_role' THEN 'service_role'
      WHEN session_user IN ('postgres', 'supabase_admin')
           AND COALESCE(NULLIF(current_setting('role', true), ''), 'none') NOT IN ('anon', 'authenticated')
        THEN 'service_role'
      ELSE COALESCE(NULLIF(current_setting('role', true), ''), 'anon')
    END
  );

  IF v_role <> 'service_role'
     AND NOT (v_role = 'authenticated' AND public.is_active_admin()) THEN
    NEW.id := OLD.id;
    NEW.auth_user_id := OLD.auth_user_id;
    NEW.external_uid := OLD.external_uid;
    NEW.email := OLD.email;
    NEW.loyalty_points := OLD.loyalty_points;
    NEW.lifetime_points_earned := OLD.lifetime_points_earned;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_customer_sensitive_fields ON public.customers;
CREATE TRIGGER trg_guard_customer_sensitive_fields
  BEFORE UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_customer_sensitive_fields();

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers can view own profile" ON public.customers;
CREATE POLICY "Customers can view own profile"
  ON public.customers
  FOR SELECT
  TO authenticated
  USING (auth.uid() = auth_user_id);

-- Customers can only create their own profile with matching email, NULL external_uid, and 0 points
DROP POLICY IF EXISTS "Customers can create own profile" ON public.customers;
CREATE POLICY "Customers can create own profile"
  ON public.customers
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = auth_user_id
    AND external_uid IS NULL
    AND lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND loyalty_points = 0
    AND lifetime_points_earned = 0
  );

-- Sensitive columns (auth_user_id, external_uid, email, loyalty_points, lifetime_points_earned)
-- are locked to OLD values by `trg_guard_customer_sensitive_fields` before WITH CHECK runs.
DROP POLICY IF EXISTS "Customers can update own profile" ON public.customers;
CREATE POLICY "Customers can update own profile"
  ON public.customers
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = auth_user_id)
  WITH CHECK (auth.uid() = auth_user_id);

DROP POLICY IF EXISTS "Admins can manage customers" ON public.customers;
CREATE POLICY "Admins can manage customers"
  ON public.customers
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 4. ORDERS (COD & UPI ONLY — NO STRIPE, ₹0 DELIVERY CHARGES)
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS public.order_number_seq START 1001;

CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE DEFAULT (
    'GG-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.order_number_seq')::text, 5, '0')
  ),
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  external_user_id text,
  customer_name text NOT NULL CHECK (char_length(trim(customer_name)) BETWEEN 2 AND 120),
  customer_email text NOT NULL CHECK (char_length(trim(customer_email)) BETWEEN 5 AND 180),
  customer_phone text NOT NULL CHECK (char_length(trim(customer_phone)) BETWEEN 7 AND 30),
  shipping_address text NOT NULL CHECK (char_length(trim(shipping_address)) BETWEEN 4 AND 400),
  shipping_city text NOT NULL CHECK (char_length(trim(shipping_city)) BETWEEN 2 AND 100),
  shipping_state text NOT NULL DEFAULT '' CHECK (char_length(shipping_state) <= 100),
  shipping_pincode text NOT NULL CHECK (char_length(trim(shipping_pincode)) BETWEEN 4 AND 12),
  subtotal_amount numeric(12, 2) NOT NULL CHECK (subtotal_amount >= 0),
  discount_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  shipping_charge numeric(12, 2) NOT NULL DEFAULT 0 CHECK (shipping_charge = 0),
  total_amount numeric(12, 2) NOT NULL CHECK (total_amount >= 0),
  points_redeemed integer NOT NULL DEFAULT 0 CHECK (points_redeemed >= 0),
  points_earned integer NOT NULL DEFAULT 0 CHECK (points_earned >= 0),
  loyalty_awarded boolean NOT NULL DEFAULT false,
  stock_restored boolean NOT NULL DEFAULT false,
  payment_method text NOT NULL CHECK (payment_method IN ('COD', 'UPI')),
  payment_status text NOT NULL DEFAULT 'pending' CHECK (
    payment_status IN ('pending', 'pending_verification', 'paid', 'failed', 'rejected', 'refunded')
  ),
  order_status text NOT NULL DEFAULT 'pending' CHECK (
    order_status IN ('pending', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled')
  ),
  order_notes text NOT NULL DEFAULT '' CHECK (char_length(order_notes) <= 1000),
  courier_name text NOT NULL DEFAULT '' CHECK (char_length(courier_name) <= 100),
  tracking_number text NOT NULL DEFAULT '' CHECK (char_length(tracking_number) <= 120),
  estimated_delivery_date date,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_customer_created
  ON public.orders (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_auth_user_created
  ON public.orders (auth_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_external_user_created
  ON public.orders (external_user_id, created_at DESC)
  WHERE external_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_status_payment
  ON public.orders (order_status, payment_status, created_at DESC);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- SECURITY INVOKER defense-in-depth trigger: blocks any non-admin / non-service-role
-- direct INSERT, UPDATE, or DELETE on `orders` even if RLS were misconfigured.
CREATE OR REPLACE FUNCTION public.guard_order_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := COALESCE(
    NULLIF(auth.role(), ''),
    CASE
      WHEN current_setting('role', true) = 'service_role' THEN 'service_role'
      WHEN session_user IN ('postgres', 'supabase_admin')
           AND COALESCE(NULLIF(current_setting('role', true), ''), 'none') NOT IN ('anon', 'authenticated')
        THEN 'service_role'
      ELSE COALESCE(NULLIF(current_setting('role', true), ''), 'anon')
    END
  );

  IF v_role <> 'service_role'
     AND NOT (v_role = 'authenticated' AND public.is_active_admin()) THEN
    RAISE EXCEPTION 'Direct order modification is forbidden. Use the secure server checkout API.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  NEW.shipping_charge := 0;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_order_integrity ON public.orders;
CREATE TRIGGER trg_guard_order_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_order_integrity();

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- Customers have SELECT-only access to their own orders
DROP POLICY IF EXISTS "Customers can view own orders" ON public.orders;
CREATE POLICY "Customers can view own orders"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = auth_user_id
    OR EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.id = orders.customer_id
        AND c.auth_user_id = auth.uid()
    )
  );

-- Explicitly remove any direct customer INSERT/UPDATE/DELETE policies on `orders`
DROP POLICY IF EXISTS "Customers can create own pending orders" ON public.orders;

DROP POLICY IF EXISTS "Admins can manage all orders" ON public.orders;
CREATE POLICY "Admins can manage all orders"
  ON public.orders
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 5. ORDER ITEMS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id text REFERENCES public.products(id) ON DELETE SET NULL,
  product_name text NOT NULL CHECK (char_length(trim(product_name)) BETWEEN 1 AND 180),
  product_sku text NOT NULL DEFAULT '' CHECK (char_length(product_sku) <= 64),
  product_image text NOT NULL DEFAULT '' CHECK (char_length(product_image) <= 2048),
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 500),
  line_total numeric(12, 2) NOT NULL CHECK (line_total >= 0),
  gift_wrap boolean NOT NULL DEFAULT false,
  gift_message text NOT NULL DEFAULT '' CHECK (char_length(gift_message) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON public.order_items (order_id);

CREATE INDEX IF NOT EXISTS idx_order_items_product_id
  ON public.order_items (product_id)
  WHERE product_id IS NOT NULL;

-- SECURITY INVOKER defense-in-depth trigger: blocks any non-admin / non-service-role
-- direct INSERT, UPDATE, or DELETE on `order_items`.
CREATE OR REPLACE FUNCTION public.guard_order_item_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := COALESCE(
    NULLIF(auth.role(), ''),
    CASE
      WHEN current_setting('role', true) = 'service_role' THEN 'service_role'
      WHEN session_user IN ('postgres', 'supabase_admin')
           AND COALESCE(NULLIF(current_setting('role', true), ''), 'none') NOT IN ('anon', 'authenticated')
        THEN 'service_role'
      ELSE COALESCE(NULLIF(current_setting('role', true), ''), 'anon')
    END
  );

  IF v_role <> 'service_role'
     AND NOT (v_role = 'authenticated' AND public.is_active_admin()) THEN
    RAISE EXCEPTION 'Direct order item modification is forbidden. Use the secure server checkout API.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_order_item_integrity ON public.order_items;
CREATE TRIGGER trg_guard_order_item_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_order_item_integrity();

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

-- Customers have SELECT-only access to items of their own orders
DROP POLICY IF EXISTS "Customers can view own order items" ON public.order_items;
CREATE POLICY "Customers can view own order items"
  ON public.order_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = order_items.order_id
        AND (
          o.auth_user_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = o.customer_id
              AND c.auth_user_id = auth.uid()
          )
        )
    )
  );

-- Explicitly remove any direct customer INSERT policy on `order_items`
DROP POLICY IF EXISTS "Customers can insert items for own pending orders" ON public.order_items;

DROP POLICY IF EXISTS "Admins can manage all order items" ON public.order_items;
CREATE POLICY "Admins can manage all order items"
  ON public.order_items
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 6. PAYMENT TRACKING (COD & UPI ONLY — NO STRIPE)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  payment_method text NOT NULL CHECK (payment_method IN ('COD', 'UPI')),
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  payment_status text NOT NULL DEFAULT 'pending' CHECK (
    payment_status IN ('pending', 'pending_verification', 'paid', 'failed', 'rejected', 'refunded')
  ),
  -- UPI fields
  upi_id_paid_to text NOT NULL DEFAULT '' CHECK (char_length(upi_id_paid_to) <= 128),
  upi_target text CHECK (upi_target IS NULL OR upi_target IN ('primary', 'alternate')),
  utr_number text CHECK (utr_number IS NULL OR char_length(trim(utr_number)) BETWEEN 6 AND 40),
  payment_proof_url text NOT NULL DEFAULT '' CHECK (char_length(payment_proof_url) <= 2048),
  -- COD fields
  cod_collected_amount numeric(12, 2) CHECK (cod_collected_amount IS NULL OR cod_collected_amount >= 0),
  cod_collected_at timestamptz,
  -- Admin verification metadata
  verified_by text NOT NULL DEFAULT '' CHECK (char_length(verified_by) <= 180),
  verified_at timestamptz,
  admin_note text NOT NULL DEFAULT '' CHECK (char_length(admin_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_order_id
  ON public.payments (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_status_method
  ON public.payments (payment_status, payment_method, created_at DESC);

-- Prevent reusing the same non-rejected UPI UTR across multiple orders
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_unique_active_utr
  ON public.payments (upper(trim(utr_number)))
  WHERE utr_number IS NOT NULL
    AND trim(utr_number) <> ''
    AND payment_status NOT IN ('rejected', 'failed');

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- SECURITY INVOKER defense-in-depth trigger: blocks any non-admin / non-service-role
-- direct INSERT, UPDATE, or DELETE on `payments`.
CREATE OR REPLACE FUNCTION public.guard_payment_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := COALESCE(
    NULLIF(auth.role(), ''),
    CASE
      WHEN current_setting('role', true) = 'service_role' THEN 'service_role'
      WHEN session_user IN ('postgres', 'supabase_admin')
           AND COALESCE(NULLIF(current_setting('role', true), ''), 'none') NOT IN ('anon', 'authenticated')
        THEN 'service_role'
      ELSE COALESCE(NULLIF(current_setting('role', true), ''), 'anon')
    END
  );

  IF v_role <> 'service_role'
     AND NOT (v_role = 'authenticated' AND public.is_active_admin()) THEN
    RAISE EXCEPTION 'Direct payment modification is forbidden. Use the secure server checkout API.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_payment_integrity ON public.payments;
CREATE TRIGGER trg_guard_payment_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_payment_integrity();

-- Keep `orders.payment_status` automatically in sync when an admin updates a payment status
CREATE OR REPLACE FUNCTION public.sync_order_payment_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    UPDATE public.orders
    SET payment_status = NEW.payment_status,
        updated_at = now()
    WHERE id = NEW.order_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_order_payment_status ON public.payments;
CREATE TRIGGER trg_sync_order_payment_status
  AFTER UPDATE OF payment_status ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_order_payment_status();

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

-- Customers have SELECT-only access to payments belonging to their own orders
DROP POLICY IF EXISTS "Customers can view own payments" ON public.payments;
CREATE POLICY "Customers can view own payments"
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = payments.order_id
        AND (
          o.auth_user_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = o.customer_id
              AND c.auth_user_id = auth.uid()
          )
        )
    )
  );

-- Explicitly remove any direct customer INSERT policy on `payments`
DROP POLICY IF EXISTS "Customers can create initial payment for own order" ON public.payments;

DROP POLICY IF EXISTS "Admins can manage all payments" ON public.payments;
CREATE POLICY "Admins can manage all payments"
  ON public.payments
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- Storefront payment configuration (COD & UPI only — NO Stripe, NO unconfirmed UPI IDs)
CREATE TABLE IF NOT EXISTS public.store_payment_settings (
  id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  payee_name text NOT NULL DEFAULT 'Gift Gallery' CHECK (char_length(trim(payee_name)) BETWEEN 2 AND 120),
  primary_upi_id text NOT NULL DEFAULT '' CHECK (char_length(primary_upi_id) <= 128),
  secondary_upi_id text NOT NULL DEFAULT '' CHECK (char_length(secondary_upi_id) <= 128),
  secondary_payee_name text NOT NULL DEFAULT '' CHECK (char_length(secondary_payee_name) <= 120),
  qr_image_url text NOT NULL DEFAULT '' CHECK (char_length(qr_image_url) <= 2048),
  instructions text NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 1000),
  enable_upi boolean NOT NULL DEFAULT false,
  enable_cod boolean NOT NULL DEFAULT true,
  updated_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_store_payment_settings_updated_at ON public.store_payment_settings;
CREATE TRIGGER trg_store_payment_settings_updated_at
  BEFORE UPDATE ON public.store_payment_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.store_payment_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read payment settings" ON public.store_payment_settings;
CREATE POLICY "Public can read payment settings"
  ON public.store_payment_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage payment settings" ON public.store_payment_settings;
CREATE POLICY "Admins can manage payment settings"
  ON public.store_payment_settings
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- Seed with COD enabled and empty placeholder UPI fields until store owner confirms live UPI IDs
INSERT INTO public.store_payment_settings (
  id,
  payee_name,
  primary_upi_id,
  secondary_upi_id,
  secondary_payee_name,
  instructions,
  enable_upi,
  enable_cod
)
VALUES (
  'default',
  'Gift Gallery',
  '',
  '',
  '',
  'Choose Cash on Delivery (COD) with ₹0 delivery charges, or pay via UPI once your store UPI ID is configured in Admin Payment Settings.',
  false,
  true
)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 7. ORDER TRACKING / STATUS HISTORY (APPEND-ONLY AUDIT TRAIL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.order_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  previous_status text,
  new_status text NOT NULL CHECK (
    new_status IN ('pending', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled')
  ),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  courier_name text NOT NULL DEFAULT '' CHECK (char_length(courier_name) <= 100),
  tracking_number text NOT NULL DEFAULT '' CHECK (char_length(tracking_number) <= 120),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 160),
  changed_by text NOT NULL DEFAULT 'system' CHECK (char_length(changed_by) <= 180),
  changed_by_role text NOT NULL DEFAULT 'system' CHECK (changed_by_role IN ('system', 'admin', 'customer')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order_created
  ON public.order_status_history (order_id, created_at ASC);

CREATE OR REPLACE FUNCTION public.log_order_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.order_status_history (
      order_id,
      previous_status,
      new_status,
      note,
      courier_name,
      tracking_number,
      changed_by,
      changed_by_role
    )
    VALUES (
      NEW.id,
      NULL,
      NEW.order_status,
      'Order placed via ' || NEW.payment_method,
      NEW.courier_name,
      NEW.tracking_number,
      NEW.customer_email,
      'customer'
    );
  ELSIF TG_OP = 'UPDATE' AND NEW.order_status IS DISTINCT FROM OLD.order_status THEN
    INSERT INTO public.order_status_history (
      order_id,
      previous_status,
      new_status,
      note,
      courier_name,
      tracking_number,
      changed_by,
      changed_by_role
    )
    VALUES (
      NEW.id,
      OLD.order_status,
      NEW.order_status,
      'Order status updated to ' || NEW.order_status,
      NEW.courier_name,
      NEW.tracking_number,
      COALESCE(NULLIF(auth.jwt() ->> 'email', ''), 'admin'),
      'admin'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_order_status_change ON public.orders;
CREATE TRIGGER trg_log_order_status_change
  AFTER INSERT OR UPDATE OF order_status ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.log_order_status_change();

ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers can view own order history" ON public.order_status_history;
CREATE POLICY "Customers can view own order history"
  ON public.order_status_history
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = order_status_history.order_id
        AND (
          o.auth_user_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = o.customer_id
              AND c.auth_user_id = auth.uid()
          )
        )
    )
  );

DROP POLICY IF EXISTS "Admins can view and append order history" ON public.order_status_history;
CREATE POLICY "Admins can view and append order history"
  ON public.order_status_history
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can insert order history" ON public.order_status_history;
CREATE POLICY "Admins can insert order history"
  ON public.order_status_history
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

-- ============================================================================
-- 8. SERVER-ONLY TRANSACTIONAL CHECKOUT & ADMIN PAYMENT VERIFICATION RPCs
--    (Granted EXCLUSIVELY to `service_role` — never callable by browser clients)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_ecommerce_order(
  p_external_user_id text,
  p_auth_user_id uuid,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_shipping_address text,
  p_shipping_city text,
  p_shipping_state text,
  p_shipping_pincode text,
  p_payment_method text,
  p_items jsonb,
  p_points_to_redeem integer DEFAULT 0,
  p_order_notes text DEFAULT '',
  p_upi_target text DEFAULT NULL,
  p_utr_number text DEFAULT NULL,
  p_payment_proof_url text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.store_payment_settings%ROWTYPE;
  v_customer_id uuid;
  v_customer_points integer := 0;
  v_order_id uuid;
  v_order_number text;
  v_payment_id uuid;
  v_payment_status text;
  v_upi_id_paid_to text := '';
  v_item jsonb;
  v_prod public.products%ROWTYPE;
  v_qty integer;
  v_line_total numeric(12, 2);
  v_subtotal numeric(12, 2) := 0;
  v_points_redeemed integer := 0;
  v_discount numeric(12, 2) := 0;
  v_total numeric(12, 2) := 0;
  v_points_earned integer := 0;
  v_clean_email text := lower(trim(COALESCE(p_customer_email, '')));
  v_clean_utr text := NULLIF(trim(COALESCE(p_utr_number, '')), '');
  v_order_items_out jsonb := '[]'::jsonb;
BEGIN
  -- 1. Validate payment method & store settings (strictly COD or UPI)
  IF p_payment_method NOT IN ('COD', 'UPI') THEN
    RAISE EXCEPTION 'Only COD and UPI payment methods are supported.';
  END IF;

  SELECT * INTO v_settings
  FROM public.store_payment_settings
  WHERE id = 'default';

  IF p_payment_method = 'COD' AND NOT COALESCE(v_settings.enable_cod, true) THEN
    RAISE EXCEPTION 'Cash on Delivery (COD) is currently disabled.';
  END IF;

  IF p_payment_method = 'UPI' THEN
    IF NOT COALESCE(v_settings.enable_upi, false) THEN
      RAISE EXCEPTION 'UPI payment is currently disabled until a verified UPI ID is configured.';
    END IF;
    IF p_upi_target = 'alternate' AND trim(COALESCE(v_settings.secondary_upi_id, '')) <> '' THEN
      v_upi_id_paid_to := trim(v_settings.secondary_upi_id);
    ELSE
      v_upi_id_paid_to := trim(COALESCE(v_settings.primary_upi_id, ''));
    END IF;
    IF v_upi_id_paid_to = '' THEN
      RAISE EXCEPTION 'Store UPI ID is not configured.';
    END IF;
    IF v_clean_utr IS NULL OR char_length(v_clean_utr) < 6 OR char_length(v_clean_utr) > 40 THEN
      RAISE EXCEPTION 'A valid UPI UTR / transaction reference (6–40 characters) is required.';
    END IF;
  END IF;

  -- 2. Validate items payload (reject empty, oversized, or duplicate productId entries)
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Order must contain between 1 and 50 items.';
  END IF;

  IF (
    SELECT count(*) <> count(DISTINCT NULLIF(trim(COALESCE(elem ->> 'productId', '')), ''))
    FROM jsonb_array_elements(p_items) AS elem
  ) THEN
    RAISE EXCEPTION 'Duplicate or missing product IDs in order items. Combine quantities per product.';
  END IF;

  -- 3. Upsert customer profile & lock row for atomic loyalty balance validation
  INSERT INTO public.customers (
    auth_user_id,
    external_uid,
    email,
    full_name,
    phone,
    address_line,
    city,
    state,
    pincode
  )
  VALUES (
    p_auth_user_id,
    NULLIF(trim(COALESCE(p_external_user_id, '')), ''),
    v_clean_email,
    trim(p_customer_name),
    trim(p_customer_phone),
    trim(p_shipping_address),
    trim(p_shipping_city),
    trim(COALESCE(p_shipping_state, '')),
    trim(p_shipping_pincode)
  )
  ON CONFLICT (email) DO UPDATE
  SET
    full_name = EXCLUDED.full_name,
    phone = EXCLUDED.phone,
    address_line = EXCLUDED.address_line,
    city = EXCLUDED.city,
    state = EXCLUDED.state,
    pincode = EXCLUDED.pincode,
    external_uid = COALESCE(public.customers.external_uid, EXCLUDED.external_uid),
    auth_user_id = COALESCE(public.customers.auth_user_id, EXCLUDED.auth_user_id),
    updated_at = now()
  RETURNING id INTO v_customer_id;

  SELECT loyalty_points INTO v_customer_points
  FROM public.customers
  WHERE id = v_customer_id
  FOR UPDATE;

  -- 4. Lock & validate every product in deterministic ID order (prevents deadlocks & overselling)
  FOR v_item IN
    SELECT elem
    FROM jsonb_array_elements(p_items) AS elem
    ORDER BY elem ->> 'productId'
  LOOP
    v_qty := COALESCE((v_item ->> 'quantity')::integer, 0);
    IF v_qty < 1 OR v_qty > 50 THEN
      RAISE EXCEPTION 'Each item quantity must be between 1 and 50.';
    END IF;

    SELECT * INTO v_prod
    FROM public.products
    WHERE id = (v_item ->> 'productId')
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product % was not found.', COALESCE(v_item ->> 'productId', 'unknown');
    END IF;

    IF v_prod.status <> 'active' THEN
      RAISE EXCEPTION 'Product "%" is currently unavailable.', v_prod.name;
    END IF;

    IF v_prod.price < 1 THEN
      RAISE EXCEPTION 'Product "%" has an invalid price.', v_prod.name;
    END IF;

    IF v_prod.stock < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for "%" (available: %).', v_prod.name, v_prod.stock;
    END IF;

    v_line_total := round((v_prod.price * v_qty)::numeric, 2);
    v_subtotal := v_subtotal + v_line_total;
  END LOOP;

  -- 5. Compute authoritative loyalty discount & total (shipping_charge is permanently ₹0)
  v_points_redeemed := GREATEST(0, COALESCE(p_points_to_redeem, 0));
  IF v_points_redeemed > 0 THEN
    IF v_points_redeemed > v_customer_points THEN
      RAISE EXCEPTION 'Insufficient loyalty points balance.';
    END IF;
    v_points_redeemed := LEAST(v_points_redeemed, GREATEST(0, floor(v_subtotal)::integer - 1));
    v_discount := v_points_redeemed::numeric(12, 2);
  END IF;

  v_total := GREATEST(1, v_subtotal - v_discount);
  v_points_earned := floor(v_total / 100)::integer;
  v_payment_status := CASE WHEN p_payment_method = 'UPI' THEN 'pending_verification' ELSE 'pending' END;

  -- 6. Insert order header
  INSERT INTO public.orders (
    customer_id,
    auth_user_id,
    external_user_id,
    customer_name,
    customer_email,
    customer_phone,
    shipping_address,
    shipping_city,
    shipping_state,
    shipping_pincode,
    subtotal_amount,
    discount_amount,
    shipping_charge,
    total_amount,
    points_redeemed,
    points_earned,
    payment_method,
    payment_status,
    order_status,
    order_notes
  )
  VALUES (
    v_customer_id,
    p_auth_user_id,
    NULLIF(trim(COALESCE(p_external_user_id, '')), ''),
    trim(p_customer_name),
    v_clean_email,
    trim(p_customer_phone),
    trim(p_shipping_address),
    trim(p_shipping_city),
    trim(COALESCE(p_shipping_state, '')),
    trim(p_shipping_pincode),
    v_subtotal,
    v_discount,
    0,
    v_total,
    v_points_redeemed,
    v_points_earned,
    p_payment_method,
    v_payment_status,
    'pending',
    left(trim(COALESCE(p_order_notes, '')), 1000)
  )
  RETURNING id, order_number INTO v_order_id, v_order_number;

  -- 7. Insert authoritative order_items & decrement product stock atomically
  FOR v_item IN
    SELECT elem
    FROM jsonb_array_elements(p_items) AS elem
    ORDER BY elem ->> 'productId'
  LOOP
    v_qty := (v_item ->> 'quantity')::integer;
    SELECT * INTO v_prod FROM public.products WHERE id = (v_item ->> 'productId');
    v_line_total := round((v_prod.price * v_qty)::numeric, 2);

    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_name,
      product_sku,
      product_image,
      unit_price,
      quantity,
      line_total,
      gift_wrap,
      gift_message
    )
    VALUES (
      v_order_id,
      v_prod.id,
      v_prod.name,
      COALESCE(v_prod.sku, ''),
      COALESCE(v_prod.image, ''),
      v_prod.price,
      v_qty,
      v_line_total,
      COALESCE((v_item ->> 'giftWrap')::boolean, false),
      left(trim(COALESCE(v_item ->> 'giftMessage', '')), 500)
    );

    UPDATE public.products
    SET stock = stock - v_qty,
        updated_at = now()
    WHERE id = v_prod.id;

    v_order_items_out := v_order_items_out || jsonb_build_array(
      jsonb_build_object(
        'productId', v_prod.id,
        'productName', v_prod.name,
        'productSku', COALESCE(v_prod.sku, ''),
        'productImage', COALESCE(v_prod.image, ''),
        'unitPrice', v_prod.price,
        'quantity', v_qty,
        'lineTotal', v_line_total
      )
    );
  END LOOP;

  -- 8. Deduct redeemed loyalty points if used
  IF v_points_redeemed > 0 THEN
    UPDATE public.customers
    SET loyalty_points = loyalty_points - v_points_redeemed,
        updated_at = now()
    WHERE id = v_customer_id;
  END IF;

  -- 9. Insert initial payment tracking row (unique active UTR index guards against reuse)
  INSERT INTO public.payments (
    order_id,
    customer_id,
    payment_method,
    amount,
    currency,
    payment_status,
    upi_id_paid_to,
    upi_target,
    utr_number,
    payment_proof_url
  )
  VALUES (
    v_order_id,
    v_customer_id,
    p_payment_method,
    v_total,
    'INR',
    v_payment_status,
    v_upi_id_paid_to,
    CASE WHEN p_payment_method = 'UPI' THEN COALESCE(p_upi_target, 'primary') ELSE NULL END,
    CASE WHEN p_payment_method = 'UPI' THEN v_clean_utr ELSE NULL END,
    CASE WHEN p_payment_method = 'UPI' THEN left(trim(COALESCE(p_payment_proof_url, '')), 2048) ELSE '' END
  )
  RETURNING id INTO v_payment_id;

  RETURN jsonb_build_object(
    'orderId', v_order_id,
    'orderNumber', v_order_number,
    'paymentId', v_payment_id,
    'subtotalAmount', v_subtotal,
    'discountAmount', v_discount,
    'shippingCharge', 0,
    'totalAmount', v_total,
    'pointsRedeemed', v_points_redeemed,
    'pointsEarned', v_points_earned,
    'paymentMethod', p_payment_method,
    'paymentStatus', v_payment_status,
    'orderStatus', 'pending',
    'items', v_order_items_out
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_ecommerce_order(
  text, uuid, text, text, text, text, text, text, text, text, jsonb, integer, text, text, text, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_ecommerce_order(
  text, uuid, text, text, text, text, text, text, text, text, jsonb, integer, text, text, text, text
) TO service_role;

-- Server-only transactional RPC for admin UPI/COD payment verification
CREATE OR REPLACE FUNCTION public.verify_ecommerce_payment(
  p_payment_id uuid,
  p_next_status text,
  p_admin_email text,
  p_admin_note text DEFAULT '',
  p_cod_collected_amount numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_next_order_status text;
  v_item RECORD;
BEGIN
  IF p_next_status NOT IN ('paid', 'rejected', 'failed', 'refunded') THEN
    RAISE EXCEPTION 'Invalid payment verification status.';
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = v_payment.order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associated order not found.';
  END IF;

  -- Idempotent no-op if already in target status
  IF v_payment.payment_status = p_next_status THEN
    RETURN jsonb_build_object(
      'paymentId', v_payment.id,
      'orderId', v_order.id,
      'orderNumber', v_order.order_number,
      'paymentStatus', v_payment.payment_status,
      'orderStatus', v_order.order_status
    );
  END IF;

  IF v_order.stock_restored AND p_next_status = 'paid' THEN
    RAISE EXCEPTION 'Cannot mark a cancelled/stock-restored order as paid.';
  END IF;

  UPDATE public.payments
  SET
    payment_status = p_next_status,
    verified_by = left(trim(p_admin_email), 180),
    verified_at = now(),
    admin_note = left(trim(COALESCE(p_admin_note, '')), 500),
    cod_collected_amount = CASE
      WHEN payment_method = 'COD' AND p_next_status = 'paid' THEN COALESCE(p_cod_collected_amount, amount)
      ELSE cod_collected_amount
    END,
    cod_collected_at = CASE
      WHEN payment_method = 'COD' AND p_next_status = 'paid' THEN now()
      ELSE cod_collected_at
    END,
    updated_at = now()
  WHERE id = p_payment_id;

  IF p_next_status = 'paid' THEN
    v_next_order_status := CASE
      WHEN v_order.order_status IN ('pending', 'cancelled') THEN 'confirmed'
      ELSE v_order.order_status
    END;

    -- Award loyalty points once upon payment confirmation
    IF NOT v_order.loyalty_awarded AND v_order.customer_id IS NOT NULL AND v_order.points_earned > 0 THEN
      UPDATE public.customers
      SET
        loyalty_points = loyalty_points + v_order.points_earned,
        lifetime_points_earned = lifetime_points_earned + v_order.points_earned,
        updated_at = now()
      WHERE id = v_order.customer_id;

      UPDATE public.orders
      SET loyalty_awarded = true
      WHERE id = v_order.id;
    END IF;
  ELSE
    v_next_order_status := CASE
      WHEN p_next_status IN ('rejected', 'failed') THEN 'cancelled'
      ELSE v_order.order_status
    END;

    -- Restore reserved product stock & refunded redeemed points once if payment is rejected/failed
    IF p_next_status IN ('rejected', 'failed') AND NOT v_order.stock_restored THEN
      FOR v_item IN
        SELECT product_id, quantity
        FROM public.order_items
        WHERE order_id = v_order.id AND product_id IS NOT NULL
      LOOP
        UPDATE public.products
        SET stock = stock + v_item.quantity,
            updated_at = now()
        WHERE id = v_item.product_id;
      END LOOP;

      IF v_order.customer_id IS NOT NULL AND v_order.points_redeemed > 0 THEN
        UPDATE public.customers
        SET loyalty_points = loyalty_points + v_order.points_redeemed,
            updated_at = now()
        WHERE id = v_order.customer_id;
      END IF;

      UPDATE public.orders
      SET stock_restored = true
      WHERE id = v_order.id;
    END IF;
  END IF;

  UPDATE public.orders
  SET
    payment_status = p_next_status,
    order_status = v_next_order_status,
    updated_at = now()
  WHERE id = v_order.id;

  INSERT INTO public.admin_audit_logs (actor_email, action, entity_type, entity_id, metadata)
  VALUES (
    left(trim(p_admin_email), 180),
    'payment_' || p_next_status,
    'payment',
    v_payment.id::text,
    jsonb_build_object(
      'orderId', v_order.id,
      'orderNumber', v_order.order_number,
      'paymentMethod', v_payment.payment_method,
      'previousStatus', v_payment.payment_status,
      'newStatus', p_next_status,
      'note', left(trim(COALESCE(p_admin_note, '')), 500)
    )
  );

  RETURN jsonb_build_object(
    'paymentId', v_payment.id,
    'orderId', v_order.id,
    'orderNumber', v_order.order_number,
    'paymentStatus', p_next_status,
    'orderStatus', v_next_order_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_ecommerce_payment(uuid, text, text, text, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_ecommerce_payment(uuid, text, text, text, numeric) TO service_role;

COMMIT;
