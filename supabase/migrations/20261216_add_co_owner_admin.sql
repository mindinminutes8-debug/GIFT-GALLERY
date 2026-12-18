-- ============================================================================
-- Gift Gallery — Grant Shop Owner Admin Access (Idempotent)
-- Ensures both verified co-owners (`mindinminutes8@gmail.com` and
-- `narpatrock13@gmail.com`) have active `super_admin` access in `admin_users`
-- and links `auth_user_id` if their confirmed Supabase Auth account already exists.
-- ============================================================================

BEGIN;

INSERT INTO public.admin_users (email, full_name, role, is_active)
VALUES
  ('mindinminutes8@gmail.com', 'Gift Gallery Owner', 'super_admin', true),
  ('narpatrock13@gmail.com', 'Gift Gallery Shop Owner', 'super_admin', true)
ON CONFLICT (email) DO UPDATE
SET
  is_active = true,
  role = 'super_admin',
  updated_at = now();

UPDATE public.admin_users a
SET auth_user_id = u.id,
    updated_at = now()
FROM auth.users u
WHERE a.auth_user_id IS NULL
  AND u.email_confirmed_at IS NOT NULL
  AND lower(u.email) = lower(a.email);

COMMIT;
