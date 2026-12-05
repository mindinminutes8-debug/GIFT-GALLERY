-- Gift Gallery — Supabase Database Schema
-- Run this script once in your Supabase Dashboard -> SQL Editor
-- Creates `booking_appointments` and `products` tables with Row Level Security (RLS).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Automatic updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 2. Booking Appointments Table
CREATE TABLE IF NOT EXISTS public.booking_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_code text NOT NULL UNIQUE,
  customer_name text NOT NULL CHECK (char_length(trim(customer_name)) BETWEEN 2 AND 120),
  customer_email text NOT NULL CHECK (char_length(trim(customer_email)) BETWEEN 5 AND 180),
  customer_phone text NOT NULL CHECK (char_length(trim(customer_phone)) BETWEEN 7 AND 30),
  appointment_type text NOT NULL CHECK (char_length(trim(appointment_type)) BETWEEN 2 AND 100),
  preferred_date date NOT NULL,
  preferred_time text NOT NULL CHECK (char_length(trim(preferred_time)) BETWEEN 2 AND 40),
  occasion text NOT NULL DEFAULT '' CHECK (char_length(occasion) <= 100),
  estimated_budget text NOT NULL DEFAULT '' CHECK (char_length(estimated_budget) <= 60),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled')),
  user_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_appointments_date_status
  ON public.booking_appointments (preferred_date, status);

CREATE INDEX IF NOT EXISTS idx_booking_appointments_created_at
  ON public.booking_appointments (created_at DESC);

DROP TRIGGER IF EXISTS trg_booking_appointments_updated_at ON public.booking_appointments;
CREATE TRIGGER trg_booking_appointments_updated_at
  BEFORE UPDATE ON public.booking_appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.booking_appointments ENABLE ROW LEVEL SECURITY;

-- Public & signed-in customers can create a new pending booking appointment
DROP POLICY IF EXISTS "Allow public booking creation" ON public.booking_appointments;
CREATE POLICY "Allow public booking creation"
  ON public.booking_appointments
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    status = 'pending'
    AND char_length(trim(customer_name)) >= 2
    AND char_length(trim(customer_email)) >= 5
    AND char_length(trim(customer_phone)) >= 7
  );

-- Note: SELECT, UPDATE, and DELETE on booking_appointments are intentionally restricted
-- to the server-side secret / service_role key to protect customer personal information.

-- 3. Products Table
CREATE TABLE IF NOT EXISTS public.products (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 160),
  sku text NOT NULL UNIQUE CHECK (char_length(trim(sku)) BETWEEN 2 AND 64),
  sku_normalized text NOT NULL,
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  price numeric(12, 2) NOT NULL CHECK (price >= 0),
  old_price numeric(12, 2) CHECK (old_price IS NULL OR old_price >= 0),
  discount integer NOT NULL DEFAULT 0 CHECK (discount BETWEEN 0 AND 100),
  category text NOT NULL DEFAULT '',
  category_slug text NOT NULL DEFAULT '',
  subcategory_slug text NOT NULL DEFAULT '',
  occasion jsonb NOT NULL DEFAULT '[]'::jsonb,
  recipient jsonb NOT NULL DEFAULT '[]'::jsonb,
  image text NOT NULL DEFAULT '',
  images jsonb NOT NULL DEFAULT '[]'::jsonb,
  stock integer NOT NULL DEFAULT 0 CHECK (stock >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  is_featured boolean NOT NULL DEFAULT false,
  is_bestseller boolean NOT NULL DEFAULT false,
  is_personalized boolean NOT NULL DEFAULT false,
  rating numeric(3, 2) NOT NULL DEFAULT 5.00,
  review_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_category_status
  ON public.products (category_slug, status);

CREATE INDEX IF NOT EXISTS idx_products_sku_normalized
  ON public.products (sku_normalized);

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

-- Ensure anon and authenticated roles have table-level privileges governed by RLS policies
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT INSERT ON TABLE public.booking_appointments TO anon, authenticated;
GRANT SELECT ON TABLE public.products TO anon, authenticated;

-- Public storefront can read active products
DROP POLICY IF EXISTS "Allow public read of active products" ON public.products;
CREATE POLICY "Allow public read of active products"
  ON public.products
  FOR SELECT
  TO anon, authenticated
  USING (status = 'active');

-- Note: INSERT, UPDATE, and DELETE on products are restricted to the server-side
-- secret / service_role key via authenticated admin endpoints.
