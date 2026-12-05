import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

function cleanEnvValue(value: unknown): string {
  const trimmed = typeof value === 'string' ? value.trim().replace(/^['"]|['"]$/g, '').trim() : '';
  if (!trimmed || trimmed.startsWith('<') || trimmed.includes('paste your')) {
    return '';
  }
  return trimmed;
}

/**
 * Normalizes any Supabase URL variant (trailing slash, /rest/v1, query params,
 * or dashboard link like https://supabase.com/dashboard/project/<ref>/...)
 * to the bare project origin: https://<ref>.supabase.co
 */
export function normalizeSupabaseProjectUrl(rawUrl: string): string {
  const cleaned = cleanEnvValue(rawUrl);
  if (!cleaned) return '';

  // Handle bare project ref (e.g. "anzgsrufqmiymwqjgvji")
  if (/^[a-z0-9]{8,40}$/i.test(cleaned)) {
    return `https://${cleaned.toLowerCase()}.supabase.co`;
  }

  const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error(
      `Invalid Supabase URL "${cleaned}". Expected bare project URL like https://<project-ref>.supabase.co`
    );
  }

  // Convert Supabase Dashboard URLs (https://supabase.com/dashboard/project/<ref>/...) to bare API URL
  if (parsed.hostname === 'supabase.com' || parsed.hostname === 'app.supabase.com') {
    const match = parsed.pathname.match(/\/project\/([a-z0-9]{8,40})(?:\/|$)/i);
    if (match?.[1]) {
      return `https://${match[1].toLowerCase()}.supabase.co`;
    }
    throw new Error(
      'Invalid Supabase URL: received a Supabase dashboard link without a project ref. Use https://<project-ref>.supabase.co'
    );
  }

  if (parsed.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/i.test(parsed.hostname)) {
    throw new Error(
      `Invalid Supabase URL "${cleaned}". Expected https://<project-ref>.supabase.co with no path.`
    );
  }

  // Strictly return bare origin (protocol + host only — no trailing slash, no /rest/v1, no path)
  return `${parsed.protocol}//${parsed.hostname.toLowerCase()}`;
}

function assertPublicBrowserKey(key: string): void {
  if (!key) return;
  if (key.startsWith('sb_secret_') || key.toLowerCase().includes('service_role')) {
    throw new Error(
      'Invalid browser key: never configure a Supabase secret or service_role key in the frontend.'
    );
  }
}

let activeSupabaseUrl = '';
let loggedInitUrl = '';

function buildSupabaseClient(rawUrl: string, anonKey: string): SupabaseClient {
  const bareUrl = normalizeSupabaseProjectUrl(rawUrl);
  assertPublicBrowserKey(anonKey);
  activeSupabaseUrl = bareUrl;
  if (loggedInitUrl !== bareUrl) {
    loggedInitUrl = bareUrl;
    console.info('[Supabase] Initialized client with bare project URL:', bareUrl);
  }
  return createClient(bareUrl, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
}

export function getSupabaseProjectUrl(): string {
  return activeSupabaseUrl;
}

const rawEnvSupabaseUrl = cleanEnvValue(import.meta.env.VITE_SUPABASE_URL);
const envSupabaseAnonKey = cleanEnvValue(
  import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
);

let initialClient: SupabaseClient | null = null;
if (rawEnvSupabaseUrl && envSupabaseAnonKey) {
  try {
    initialClient = buildSupabaseClient(rawEnvSupabaseUrl, envSupabaseAnonKey);
  } catch (err) {
    console.error('[Supabase] Invalid VITE_SUPABASE_URL configuration:', err);
    initialClient = null;
  }
}

export const supabase: SupabaseClient | null = initialClient;

let cachedClient: SupabaseClient | null = supabase;
let pendingClientPromise: Promise<SupabaseClient> | null = null;

/**
 * Returns the browser Supabase client initialized strictly with the bare public
 * project URL and anon/publishable key (never a service_role or secret key).
 * Uses VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY when set, and falls back
 * to the public config endpoint if configured via server environment variables.
 */
export async function getSupabaseClient(): Promise<SupabaseClient> {
  if (cachedClient) return cachedClient;
  if (pendingClientPromise) return pendingClientPromise;

  pendingClientPromise = (async () => {
    const res = await fetch('/api/supabase/public-config', { method: 'GET' });
    const payload = (await res.json().catch(() => ({}))) as {
      url?: string;
      anonKey?: string;
      error?: string;
    };

    if (!res.ok || !payload.url || !payload.anonKey) {
      throw new Error(
        payload.error ||
          'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (public anon/publishable key only) in your environment settings.'
      );
    }

    cachedClient = buildSupabaseClient(payload.url, payload.anonKey);
    return cachedClient;
  })().finally(() => {
    pendingClientPromise = null;
  });

  return pendingClientPromise;
}
