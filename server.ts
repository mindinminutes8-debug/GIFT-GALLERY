import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import dotenv from 'dotenv';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');

const distPath = path.resolve(__dirname, 'dist');
const indexHtmlPath = path.join(distPath, 'index.html');
const useProductionStatic =
  process.env.NODE_ENV === 'production' ||
  (process.env.NODE_ENV !== 'development' && fs.existsSync(indexHtmlPath));

const isBehindLocalNginx =
  !useProductionStatic &&
  Boolean(process.env.NGINX_PORT) &&
  (!process.env.PORT || process.env.PORT === process.env.NGINX_PORT);

// Cloud Run adds 1 proxy hop; AI Studio dev preview adds local nginx + Cloud Run (2 hops)
app.set('trust proxy', isBehindLocalNginx ? 2 : 1);

const PORT = useProductionStatic
  ? Number(process.env.PORT) || Number(process.env.DEFAULT_APP_PORT) || 3000
  : process.env.PORT && process.env.PORT !== process.env.NGINX_PORT
    ? Number(process.env.PORT)
    : Number(process.env.DEFAULT_APP_PORT) || 3000;

const defaultJsonParser = express.json({ limit: '100kb' });
const LARGE_BODY_PARSERS: Record<string, ReturnType<typeof express.json>> = {
  '/api/gemini/analyze-image': express.json({ limit: '8mb' }),
  '/api/admin/supabase/products': express.json({ limit: '5mb' }),
  '/api/admin/supabase/products/bulk': express.json({ limit: '5mb' }),
  '/api/admin/supabase/products/bulk-delete': express.json({ limit: '512kb' }),
};

app.use((req, res, next) => {
  const normalizedPath = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;
  const customParser = req.method === 'POST' ? LARGE_BODY_PARSERS[normalizedPath] : undefined;
  if (customParser) {
    customParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});

// Global security headers (keep iframe embeddable inside AI Studio preview)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

function handleInternalError(res: Response, context: string, error: unknown): void {
  console.error(`[${context}]`, error);
  res.status(500).json({ error: 'An internal server error occurred. Please try again later.' });
}

// Simple sliding-window in-memory rate limiter
function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (hits.get(clientIp) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    recent.push(now);
    hits.set(clientIp, recent);
    if (hits.size > 5000) {
      for (const [k, timestamps] of hits.entries()) {
        if (timestamps.every((ts) => now - ts >= windowMs)) hits.delete(k);
      }
    }
    next();
  };
}

const chatLimiter = createRateLimiter(20, 60_000);
const visionLimiter = createRateLimiter(6, 60_000);
const ttsLimiter = createRateLimiter(10, 60_000);
const checkoutLimiter = createRateLimiter(12, 60_000);
const orderReadLimiter = createRateLimiter(30, 60_000);
const orderTrackingLimiter = createRateLimiter(20, 60_000);
const mediaLimiter = createRateLimiter(120, 60_000);
const appointmentLimiter = createRateLimiter(12, 60_000);
const adminSupabaseLimiter = createRateLimiter(60, 60_000);

const CANONICAL_APP_URL = 'https://giftgalleryshop.in';
const DEFAULT_PREVIEW_ORIGIN = 'https://ais-dev-4ecjyfkirwsmhf7udr2w45-38493564546.asia-east1.run.app';
const DEFAULT_PUBLISHED_ORIGIN = 'https://ais-pre-4ecjyfkirwsmhf7udr2w45-38493564546.asia-east1.run.app';

const TRUSTED_APP_ORIGINS = new Set<string>([
  CANONICAL_APP_URL,
  'https://www.giftgalleryshop.in',
  DEFAULT_PREVIEW_ORIGIN,
  DEFAULT_PUBLISHED_ORIGIN,
]);

for (const envUrl of [process.env.APP_URL, process.env.SHARED_APP_URL]) {
  if (envUrl && /^https?:\/\//i.test(envUrl.trim())) {
    try {
      TRUSTED_APP_ORIGINS.add(new URL(envUrl.trim()).origin);
    } catch {
      // Ignore invalid configured URL
    }
  }
}

function isTrustedOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Same-origin/curl without Origin header
  try {
    const parsedOrigin = new URL(origin);
    if (TRUSTED_APP_ORIGINS.has(parsedOrigin.origin)) {
      return true;
    }
    if (
      !useProductionStatic &&
      (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') &&
      (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function requireTrustedOrigin(req: Request, res: Response, next: NextFunction) {
  if (!isTrustedOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  next();
}

function resolveTrustedAppUrl(_req?: Request): string {
  const envAppUrl = (process.env.APP_URL || '').trim();
  if (envAppUrl && /^https?:\/\//i.test(envAppUrl)) {
    try {
      const parsed = new URL(envAppUrl);
      if (!parsed.hostname.endsWith('.run.app')) {
        return envAppUrl.replace(/\/+$/, '');
      }
    } catch {
      // Fall back to canonical URL
    }
  }
  return CANONICAL_APP_URL;
}

// Read Firebase applet config for Firestore REST queries & ID token verification
let firebaseConfig: { apiKey?: string; projectId?: string; firestoreDatabaseId?: string } = {};
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  }
} catch (err) {
  console.warn('Could not read firebase-applet-config.json:', err);
}

// Strictly allowed admin emails — ONLY these two verified emails can access /api/admin/*
const ALLOWED_ADMIN_EMAILS = new Set([
  'mindinminutes8@gmail.com',
  'narpatrock13@gmail.com',
]);

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface AuthenticatedRequest extends Request {
  authUser?: VerifiedFirebaseUser;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser | null> {
  if (!idToken || !firebaseConfig.apiKey) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const account = json.users?.[0];
    if (!account?.localId) return null;
    return {
      uid: account.localId,
      email: (account.email || '').trim().toLowerCase(),
      emailVerified: Boolean(account.emailVerified),
    };
  } catch {
    return null;
  }
}

async function verifySupabaseAccessToken(accessToken: string): Promise<VerifiedFirebaseUser | null> {
  if (!accessToken) return null;
  try {
    const cfg = resolveSupabaseConfig();
    if (!cfg) return null;
    const verificationKey = cfg.hasSecretKey ? cfg.adminKey : cfg.publicKey;
    if (!verificationKey) return null;
    const client = createClient(cfg.url, verificationKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data?.user?.id) return null;
    const email = (data.user.email || '').trim().toLowerCase();
    const emailVerified = Boolean(data.user.email_confirmed_at || data.user.confirmed_at);
    return {
      uid: data.user.id,
      email,
      emailVerified,
    };
  } catch {
    return null;
  }
}

async function verifyBearerUserToken(token: string): Promise<VerifiedFirebaseUser | null> {
  if (!token) return null;
  const firebaseUser = await verifyFirebaseIdToken(token);
  if (firebaseUser) return firebaseUser;
  return verifySupabaseAccessToken(token);
}

async function isVerifiedActiveAdmin(verified: VerifiedFirebaseUser): Promise<boolean> {
  const email = (verified.email || '').trim().toLowerCase();
  return Boolean(verified.emailVerified && email && ALLOWED_ADMIN_EMAILS.has(email));
}

async function requireAuthenticatedUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!idToken) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }
  const verified = await verifyBearerUserToken(idToken);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired authentication session. Please sign in again.' });
    return;
  }
  req.authUser = verified;
  next();
}

async function requireAdminAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!idToken) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  const verified = await verifyBearerUserToken(idToken);
  const email = (verified?.email || '').trim().toLowerCase();
  if (!verified || !verified.emailVerified || !ALLOWED_ADMIN_EMAILS.has(email)) {
    res.status(403).json({ error: 'Authorized admin access is required.' });
    return;
  }
  req.authUser = verified;
  next();
}

function cleanEnvValue(raw: string | undefined): string {
  return (raw || '').trim().replace(/^['"]|['"]$/g, '').trim();
}

function readJwtRole(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      role?: unknown;
    };
    return typeof payload.role === 'string' ? payload.role.toLowerCase() : null;
  } catch {
    return null;
  }
}

function isLikelyPublishableOrAnonKey(key: string): boolean {
  if (!key) return false;
  if (key.startsWith('sb_publishable_')) return true;
  return readJwtRole(key) === 'anon';
}

function normalizeSupabaseUrl(rawUrl: string, rawProjectId = ''): string | null {
  const cleanedUrl = cleanEnvValue(rawUrl);
  const cleanedId = cleanEnvValue(rawProjectId);

  if (!cleanedUrl) {
    if (!cleanedId) return null;
    if (!/^[a-z0-9]{8,40}$/i.test(cleanedId)) {
      throw new Error('Invalid SUPABASE_PROJECT_ID format.');
    }
    return `https://${cleanedId.toLowerCase()}.supabase.co`;
  }

  if (/^[a-z0-9]{8,40}$/i.test(cleanedUrl)) {
    return `https://${cleanedUrl.toLowerCase()}.supabase.co`;
  }

  const withScheme = /^https?:\/\//i.test(cleanedUrl) ? cleanedUrl : `https://${cleanedUrl}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Invalid SUPABASE_URL format.');
  }

  if (parsed.hostname === 'supabase.com' || parsed.hostname === 'app.supabase.com') {
    const match = parsed.pathname.match(/\/project\/([a-z0-9]{8,40})(?:\/|$)/i);
    if (match?.[1]) {
      return `https://${match[1].toLowerCase()}.supabase.co`;
    }
    throw new Error('SUPABASE_URL must be https://<project-id>.supabase.co (not a dashboard link).');
  }

  if (parsed.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/i.test(parsed.hostname)) {
    throw new Error('SUPABASE_URL must be a valid https://<project-id>.supabase.co address.');
  }

  return `${parsed.protocol}//${parsed.hostname.toLowerCase()}`;
}

function resolveSupabaseConfig(): {
  url: string;
  publicKey: string;
  adminKey: string;
  hasSecretKey: boolean;
  secretKeyMisconfigured: boolean;
} | null {
  const rawUrl = cleanEnvValue(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL);
  const rawProjectId = cleanEnvValue(process.env.SUPABASE_PROJECT_ID);
  const bareUrl = normalizeSupabaseUrl(rawUrl, rawProjectId);
  if (!bareUrl) return null;

  const publicKey = cleanEnvValue(
    process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY
  );
  const rawSecretKey = cleanEnvValue(
    process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SERVICE_KEY
  );
  const secretKeyMisconfigured = Boolean(rawSecretKey) && isLikelyPublishableOrAnonKey(rawSecretKey);
  const validSecretKey = secretKeyMisconfigured ? '' : rawSecretKey;

  const safePublicKey =
    publicKey &&
    !publicKey.startsWith('sb_secret_') &&
    readJwtRole(publicKey) !== 'service_role'
      ? publicKey
      : '';

  if (!safePublicKey && !validSecretKey) return null;

  return {
    url: bareUrl,
    publicKey: safePublicKey,
    adminKey: validSecretKey,
    hasSecretKey: Boolean(validSecretKey),
    secretKeyMisconfigured,
  };
}

function getSupabaseClient(mode: 'public' | 'admin'): {
  client: SupabaseClient;
  hasSecretKey: boolean;
} {
  const cfg = resolveSupabaseConfig();
  if (!cfg) {
    throw new Error(
      'Supabase is not configured yet. Add SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY in AI Studio Settings -> Secrets.'
    );
  }
  if (mode === 'admin') {
    if (cfg.secretKeyMisconfigured) {
      throw new Error(
        'SUPABASE_SECRET_KEY appears to be set to a publishable/anon key instead of a secret (sb_secret_... or service_role) key. Update SUPABASE_SECRET_KEY in Settings -> Secrets.'
      );
    }
    if (!cfg.hasSecretKey || !cfg.adminKey) {
      throw new Error(
        'SUPABASE_SECRET_KEY is not available to the server. Add your Supabase secret (sb_secret_... or service_role) key in Settings -> Secrets and restart the server.'
      );
    }
    const client = createClient(cfg.url, cfg.adminKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    return { client, hasSecretKey: true };
  }

  if (!cfg.publicKey) {
    throw new Error(
      'Supabase public key is missing. Add SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) in Settings -> Secrets.'
    );
  }
  const client = createClient(cfg.url, cfg.publicKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return { client, hasSecretKey: cfg.hasSecretKey };
}

function getRequiredAdminSupabaseClient(res: Response, actionLabel: string): SupabaseClient | null {
  const cfg = resolveSupabaseConfig();
  if (!cfg) {
    res.status(503).json({
      error: `Supabase is not configured. Add SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY in Settings -> Secrets to ${actionLabel}.`,
    });
    return null;
  }
  if (cfg.secretKeyMisconfigured) {
    res.status(503).json({
      error:
        'SUPABASE_SECRET_KEY is currently set to a publishable/anon key. Replace it with your Supabase Secret key (sb_secret_... or service_role) in Settings -> Secrets.',
    });
    return null;
  }
  if (!cfg.hasSecretKey || !cfg.adminKey) {
    res.status(503).json({
      error: `SUPABASE_SECRET_KEY is required in server Secrets to ${actionLabel}.`,
    });
    return null;
  }
  return getSupabaseClient('admin').client;
}

function formatSupabaseError(
  error: { code?: string; message?: string } | null | undefined,
  _isAdminOp: boolean
): string {
  console.error('[Supabase database error]', error);
  return 'A database error occurred. Please try again later.';
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^[+\d][\d\s\-()]{6,24}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const APPOINTMENT_STATUSES = new Set(['pending', 'confirmed', 'completed', 'cancelled']);
const ALLOWED_APPOINTMENT_TYPES = new Set([
  'In-Store Gift Consultation',
  'Corporate & Bulk Gifting',
  'Wedding & Festive Hampers',
  'Custom Personalized Gift Design',
  'Video / Phone Concierge Call',
]);
const ALLOWED_TIME_SLOTS = new Set([
  '10:00 AM - 11:00 AM',
  '11:00 AM - 12:00 PM',
  '12:00 PM - 01:00 PM',
  '02:00 PM - 03:00 PM',
  '03:00 PM - 04:00 PM',
  '04:00 PM - 05:00 PM',
  '05:00 PM - 06:00 PM',
  '06:00 PM - 07:00 PM',
  '07:00 PM - 08:00 PM',
]);

function isSafeProductImageUrl(url: string, allowDataImage = false): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (
    allowDataImage &&
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
  ) {
    return trimmed.length <= 450_000;
  }
  if (trimmed.length > 2048) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafePaymentProofUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return /^proof:proof_[0-9]+_[a-z0-9]+$/.test(trimmed);
}

interface SupabaseAppointmentRow {
  id: string;
  booking_code: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  appointment_type: string;
  preferred_date: string;
  preferred_time: string;
  occasion: string;
  estimated_budget: string;
  notes: string;
  status: string;
  user_id?: string | null;
  created_at: string;
  updated_at?: string;
}

function mapSupabaseAppointment(row: SupabaseAppointmentRow) {
  return {
    id: row.id,
    bookingCode: row.booking_code,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerPhone: row.customer_phone,
    appointmentType: row.appointment_type,
    preferredDate: row.preferred_date,
    preferredTime: row.preferred_time,
    occasion: row.occasion || '',
    estimatedBudget: row.estimated_budget || '',
    notes: row.notes || '',
    status: APPOINTMENT_STATUSES.has(row.status) ? row.status : 'pending',
    userId: row.user_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

function sanitizeProductRowForSupabase(raw: Record<string, unknown>) {
  const id = String(raw.id || '').trim();
  const name = String(raw.name || '').trim();
  const sku = String(raw.sku || '').trim();
  if (!id || id.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error('Invalid product ID.');
  }
  if (name.length < 2 || name.length > 160) {
    throw new Error('Product name must be between 2 and 160 characters.');
  }
  if (sku.length < 2 || sku.length > 64) {
    throw new Error('Product SKU must be between 2 and 64 characters.');
  }

  const price = Number(raw.price);
  if (!Number.isFinite(price) || price < 0 || price > 10_000_000) {
    throw new Error('Invalid product price.');
  }

  const oldPriceRaw =
    raw.oldPrice !== undefined && raw.oldPrice !== null && raw.oldPrice !== ''
      ? Number(raw.oldPrice)
      : null;
  const oldPrice =
    oldPriceRaw !== null && Number.isFinite(oldPriceRaw) && oldPriceRaw >= 0 && oldPriceRaw <= 10_000_000
      ? Math.round(oldPriceRaw * 100) / 100
      : null;

  const stock = Math.max(0, Math.min(1_000_000, Math.floor(Number(raw.stock) || 0)));
  const status = raw.status === 'inactive' ? 'inactive' : 'active';
  const rawImages = Array.isArray(raw.images) ? raw.images : raw.image ? [raw.image] : [];
  const images = rawImages
    .map((u) => String(u || '').trim())
    .filter((u) => isSafeProductImageUrl(u, true))
    .slice(0, 10);
  const primaryImage =
    typeof raw.image === 'string' && isSafeProductImageUrl(raw.image, true)
      ? raw.image.trim()
      : images[0] || '';

  const skuNormalized =
    typeof raw.skuNormalized === 'string' && raw.skuNormalized.trim()
      ? raw.skuNormalized.trim().toUpperCase().slice(0, 64)
      : sku.toUpperCase().replace(/\s+/g, '');

  const discount = Math.max(0, Math.min(100, Math.round(Number(raw.discount) || 0)));
  const rating = Math.max(0, Math.min(5, Number(raw.rating) || 5));
  const reviewCount = Math.max(0, Math.floor(Number(raw.reviewCount) || 0));

  const occasion = Array.isArray(raw.occasion)
    ? raw.occasion.map((v) => String(v || '').trim().slice(0, 60)).filter(Boolean).slice(0, 15)
    : [];
  const recipient = Array.isArray(raw.recipient)
    ? raw.recipient.map((v) => String(v || '').trim().slice(0, 60)).filter(Boolean).slice(0, 15)
    : [];

  return {
    id,
    name,
    sku,
    sku_normalized: skuNormalized,
    description: String(raw.description || '').trim().slice(0, 4000),
    price: Math.round(price * 100) / 100,
    old_price: oldPrice,
    discount,
    category: String(raw.category || '').trim().slice(0, 120),
    category_slug: String(raw.categorySlug || '').trim().slice(0, 80),
    subcategory_slug: String(raw.subcategorySlug || '').trim().slice(0, 80),
    occasion,
    recipient,
    image: primaryImage,
    images,
    stock,
    status,
    is_featured: Boolean(raw.isFeatured),
    is_bestseller: Boolean(raw.isBestseller),
    is_personalized: Boolean(raw.isPersonalized),
    rating: Math.round(rating * 100) / 100,
    review_count: reviewCount,
    created_at:
      typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt))
        ? raw.createdAt
        : new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function getFirestoreDocUrl(collectionPath: string, docId: string): string {
  const projectId = firebaseConfig.projectId;
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  if (!projectId) {
    throw new Error('Firebase project not configured.');
  }
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/${collectionPath}/${encodeURIComponent(docId)}`;
}

type FirestoreFieldValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
};

function getGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      ...(apiVersion ? { apiVersion } : {}),
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isPaidTierRestrictionError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('403') ||
    msg.includes('429') ||
    msg.includes('permission_denied') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('billing') ||
    msg.includes('paid')
  );
}

function isTransientUnavailableError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return msg.includes('503') || msg.includes('unavailable') || msg.includes('high demand');
}

const ALLOWED_CHAT_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-argon',
  'gemini-4-carbon',
]);

const ALLOWED_MEDIA_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const ALLOWED_VISION_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const FIXED_CONCIERGE_INSTRUCTION =
  'You are the Gift Gallery Concierge at Shop No 1, Marol Village Rd, Andheri East, Mumbai. Help customers choose luxury artisanal gifts across our 11 categories: Birthday Gifts, Books & Stationery, Anniversary & Romantic, Wedding Gifts, Festival Gifts, Baby & Kids, Personalized Gifts, Corporate Gifts, Gift Hampers & Combos, Home Decor, and Kitchen & Dining. Quote budgets in INR (₹), highlight free pan-India shipping on all orders (₹0 delivery charges), free gift wrapping above ₹1,999, and UPI-only payments ("Pay the exact order amount by UPI, then enter the UTR (transaction reference number) to complete your order. Delivery is free."), and keep answers warm, helpful, and concise.';

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'gift-gallery-api' });
});

// Verify active administrator access for both Firebase Google and Supabase sessions
app.get('/api/admin/me', requireTrustedOrigin, adminSupabaseLimiter, requireAdminAuth, (req: AuthenticatedRequest, res) => {
  res.json({
    authorized: true,
    email: req.authUser?.email || '',
  });
});

// Public endpoint: create a booking appointment in Supabase
app.post('/api/appointments', requireTrustedOrigin, appointmentLimiter, async (req, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const customerName = String(body.customerName || '').trim();
    const customerEmail = String(body.customerEmail || '').trim().toLowerCase();
    const customerPhone = String(body.customerPhone || '').trim();
    const appointmentType = String(body.appointmentType || '').trim();
    const preferredDate = String(body.preferredDate || '').trim();
    const preferredTime = String(body.preferredTime || '').trim();
    const occasion = String(body.occasion || '').trim().slice(0, 100);
    const estimatedBudget = String(body.estimatedBudget || '').trim().slice(0, 60);
    const notes = String(body.notes || '').trim().slice(0, 1500);

    if (customerName.length < 2 || customerName.length > 120) {
      res.status(400).json({ error: 'Please enter your full name (2–120 characters).' });
      return;
    }
    if (!EMAIL_REGEX.test(customerEmail) || customerEmail.length > 180) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!PHONE_REGEX.test(customerPhone)) {
      res.status(400).json({ error: 'Please enter a valid phone number.' });
      return;
    }
    if (!ALLOWED_APPOINTMENT_TYPES.has(appointmentType)) {
      res.status(400).json({ error: 'Please select a valid appointment type.' });
      return;
    }
    if (!DATE_REGEX.test(preferredDate) || Number.isNaN(Date.parse(preferredDate))) {
      res.status(400).json({ error: 'Please select a valid appointment date.' });
      return;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    if (preferredDate < todayIso) {
      res.status(400).json({ error: 'Appointment date cannot be in the past.' });
      return;
    }
    if (!ALLOWED_TIME_SLOTS.has(preferredTime)) {
      res.status(400).json({ error: 'Please select a valid preferred time slot.' });
      return;
    }

    const client = getRequiredAdminSupabaseClient(res, 'save booking appointments');
    if (!client) return;

    const id = crypto.randomUUID();
    const bookingCode = `GG-APT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();

    const row: SupabaseAppointmentRow = {
      id,
      booking_code: bookingCode,
      customer_name: customerName,
      customer_email: customerEmail,
      customer_phone: customerPhone,
      appointment_type: appointmentType,
      preferred_date: preferredDate,
      preferred_time: preferredTime,
      occasion,
      estimated_budget: estimatedBudget,
      notes,
      status: 'pending',
      user_id: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const { error } = await client.from('booking_appointments').insert(row);
    if (error) {
      console.error('Supabase insert appointment error:', error);
      res.status(502).json({ error: formatSupabaseError(error, true) });
      return;
    }

    res.status(201).json({ appointment: mapSupabaseAppointment(row) });
  } catch (error) {
    handleInternalError(res, 'POST /api/appointments', error);
  }
});

// Admin endpoints: list, update, delete booking appointments in Supabase
app.get('/api/admin/appointments', requireTrustedOrigin, adminSupabaseLimiter, requireAdminAuth, async (_req, res) => {
  try {
    const client = getRequiredAdminSupabaseClient(res, 'view customer appointments');
    if (!client) return;

    const { data, error } = await client
      .from('booking_appointments')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) {
      console.warn('Supabase fetch appointments warning:', error.code, error.message);
      res.status(502).json({ error: formatSupabaseError(error, true) });
      return;
    }

    const appointments = (data || []).map((row) =>
      mapSupabaseAppointment(row as SupabaseAppointmentRow)
    );
    res.json({ appointments });
  } catch (error) {
    handleInternalError(res, 'GET /api/admin/appointments', error);
  }
});

app.patch(
  '/api/admin/appointments/:id',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid appointment ID.' });
        return;
      }

      const body = (req.body || {}) as { status?: string; notes?: string };
      const status = String(body.status || '').trim().toLowerCase();
      if (!APPOINTMENT_STATUSES.has(status)) {
        res.status(400).json({ error: 'Invalid appointment status.' });
        return;
      }

      const updates: Record<string, unknown> = {
        status,
        updated_at: new Date().toISOString(),
      };
      if (typeof body.notes === 'string') {
        updates.notes = body.notes.trim().slice(0, 1500);
      }

      const client = getRequiredAdminSupabaseClient(res, 'update customer appointments');
      if (!client) return;

      const { data, error } = await client
        .from('booking_appointments')
        .update(updates)
        .eq('id', id)
        .select('*')
        .maybeSingle();

      if (error) {
        console.warn('Supabase update appointment warning:', error.code, error.message);
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }
      if (!data) {
        res.status(404).json({ error: 'Appointment not found.' });
        return;
      }

      res.json({ appointment: mapSupabaseAppointment(data as SupabaseAppointmentRow) });
    } catch (error) {
      handleInternalError(res, 'PATCH /api/admin/appointments/:id', error);
    }
  }
);

app.delete(
  '/api/admin/appointments/:id',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid appointment ID.' });
        return;
      }

      const client = getRequiredAdminSupabaseClient(res, 'delete customer appointments');
      if (!client) return;

      const { error } = await client.from('booking_appointments').delete().eq('id', id);
      if (error) {
        console.warn('Supabase delete appointment warning:', error.code, error.message);
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }

      res.json({ ok: true });
    } catch (error) {
      handleInternalError(res, 'DELETE /api/admin/appointments/:id', error);
    }
  }
);

// Public browser config: returns ONLY bare public Supabase URL and anon/publishable key (never secret/service_role)
app.get('/api/supabase/public-config', mediaLimiter, (_req, res) => {
  try {
    const rawUrl = cleanEnvValue(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL);
    const rawProjectId = cleanEnvValue(process.env.SUPABASE_PROJECT_ID);
    const bareUrl = normalizeSupabaseUrl(rawUrl, rawProjectId);

    const publicKey = cleanEnvValue(
      process.env.VITE_SUPABASE_ANON_KEY ||
        process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_ANON_KEY
    );

    if (!bareUrl || !publicKey) {
      res.status(503).json({
        error:
          'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (or SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY) in Settings -> Secrets.',
      });
      return;
    }

    if (
      publicKey.startsWith('sb_secret_') ||
      publicKey.toLowerCase().includes('service_role') ||
      readJwtRole(publicKey) === 'service_role'
    ) {
      handleInternalError(
        res,
        'GET /api/supabase/public-config',
        new Error('Refusing to expose non-public Supabase key to browser.')
      );
      return;
    }

    res.json({
      url: bareUrl,
      anonKey: publicKey,
    });
  } catch (err) {
    handleInternalError(res, 'GET /api/supabase/public-config', err);
  }
});

// Public read: active products from Supabase (read-only, strictly filtered to status = 'active')
app.get('/api/supabase/products', mediaLimiter, async (_req, res) => {
  try {
    const { client: publicClient, hasSecretKey } = getSupabaseClient('public');
    let { data, error } = await publicClient
      .from('products')
      .select('*')
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(500);

    // If the anon role lacks table-level SELECT grant (SQLSTATE 42501), fall back on the server
    // while strictly enforcing read-only access to active storefront products only.
    if (
      error &&
      hasSecretKey &&
      (error.code === '42501' || (error.message || '').toLowerCase().includes('permission denied'))
    ) {
      const { client: serverClient } = getSupabaseClient('admin');
      const retry = await serverClient
        .from('products')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(500);
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(502).json({ error: formatSupabaseError(error, false) });
      return;
    }
    res.json({ products: data || [] });
  } catch (error) {
    handleInternalError(res, 'GET /api/supabase/products', error);
  }
});

// Public read: single active product by ID from Supabase (strictly filtered to status = 'active')
app.get('/api/supabase/products/:id', mediaLimiter, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!id || id.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }

    const { client: publicClient, hasSecretKey } = getSupabaseClient('public');
    let { data, error } = await publicClient
      .from('products')
      .select('*')
      .eq('id', id)
      .eq('status', 'active')
      .maybeSingle();

    if (
      error &&
      hasSecretKey &&
      (error.code === '42501' || (error.message || '').toLowerCase().includes('permission denied'))
    ) {
      const { client: serverClient } = getSupabaseClient('admin');
      const retry = await serverClient
        .from('products')
        .select('*')
        .eq('id', id)
        .eq('status', 'active')
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(502).json({ error: formatSupabaseError(error, false) });
      return;
    }
    res.json({ product: data || null });
  } catch (error) {
    handleInternalError(res, 'GET /api/supabase/products/:id', error);
  }
});

// Admin endpoints: read, upsert, patch, bulk sync, and delete products in Supabase (strictly server-side SUPABASE_SECRET_KEY)
app.get(
  '/api/admin/supabase/products',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (_req, res) => {
    try {
      const client = getRequiredAdminSupabaseClient(res, 'manage catalog products');
      if (!client) return;

      const { data, error } = await client
        .from('products')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000);

      if (error) {
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }
      res.json({ products: data || [] });
    } catch (error) {
      handleInternalError(res, 'GET /api/admin/supabase/products', error);
    }
  }
);

app.post(
  '/api/admin/supabase/products',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req, res) => {
    try {
      const rawProduct = (req.body as { product?: Record<string, unknown> })?.product;
      if (!rawProduct || typeof rawProduct !== 'object') {
        res.status(400).json({ error: 'Valid product payload is required.' });
        return;
      }

      const row = sanitizeProductRowForSupabase(rawProduct);
      const client = getRequiredAdminSupabaseClient(res, 'save products');
      if (!client) return;

      const { data, error } = await client
        .from('products')
        .upsert(row, { onConflict: 'id' })
        .select('*')
        .single();
      if (error) {
        console.error('Supabase upsert product error:', error);
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }

      res.json({ ok: true, id: row.id, product: data || row });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save product to Supabase.';
      res.status(400).json({ error: message });
    }
  }
);

app.patch(
  '/api/admin/supabase/products/:id',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
        res.status(400).json({ error: 'Invalid product ID.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const fields =
        body.fields && typeof body.fields === 'object'
          ? (body.fields as Record<string, unknown>)
          : body;

      const updates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      let changedCount = 0;

      if (fields.price !== undefined) {
        const price = Number(fields.price);
        if (!Number.isFinite(price) || price < 0 || price > 10_000_000) {
          res.status(400).json({ error: 'Invalid product price.' });
          return;
        }
        updates.price = Math.round(price * 100) / 100;
        changedCount += 1;
      }
      if (fields.old_price !== undefined) {
        if (fields.old_price === null || fields.old_price === '') {
          updates.old_price = null;
        } else {
          const oldPrice = Number(fields.old_price);
          if (!Number.isFinite(oldPrice) || oldPrice < 0 || oldPrice > 10_000_000) {
            res.status(400).json({ error: 'Invalid original price / MRP.' });
            return;
          }
          updates.old_price = Math.round(oldPrice * 100) / 100;
        }
        changedCount += 1;
      }
      if (fields.discount !== undefined) {
        const discount = Number(fields.discount);
        if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
          res.status(400).json({ error: 'Invalid discount percentage.' });
          return;
        }
        updates.discount = Math.round(discount);
        changedCount += 1;
      }
      if (fields.stock !== undefined) {
        const stock = Number(fields.stock);
        if (!Number.isFinite(stock) || stock < 0 || stock > 1_000_000) {
          res.status(400).json({ error: 'Invalid stock quantity.' });
          return;
        }
        updates.stock = Math.floor(stock);
        changedCount += 1;
      }
      if (fields.status !== undefined) {
        if (fields.status !== 'active' && fields.status !== 'inactive') {
          res.status(400).json({ error: 'Status must be active or inactive.' });
          return;
        }
        updates.status = fields.status;
        changedCount += 1;
      }
      if (fields.is_featured !== undefined) {
        updates.is_featured = Boolean(fields.is_featured);
        changedCount += 1;
      }
      if (fields.is_bestseller !== undefined) {
        updates.is_bestseller = Boolean(fields.is_bestseller);
        changedCount += 1;
      }
      if (fields.is_personalized !== undefined) {
        updates.is_personalized = Boolean(fields.is_personalized);
        changedCount += 1;
      }

      if (changedCount === 0) {
        res.status(400).json({ error: 'No valid product fields provided for update.' });
        return;
      }

      const client = getRequiredAdminSupabaseClient(res, 'update products');
      if (!client) return;

      const { data, error } = await client
        .from('products')
        .update(updates)
        .eq('id', id)
        .select('*')
        .maybeSingle();

      if (error) {
        console.error('Supabase patch product error:', error);
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }
      if (!data) {
        res.status(404).json({ error: 'Product not found in Supabase.' });
        return;
      }

      res.json({ ok: true, product: data });
    } catch (error) {
      handleInternalError(res, 'PATCH /api/admin/supabase/products/:id', error);
    }
  }
);

app.post(
  '/api/admin/supabase/products/bulk',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req, res) => {
    try {
      const rawProducts = (req.body as { products?: Array<Record<string, unknown>> })?.products;
      if (!Array.isArray(rawProducts) || rawProducts.length === 0 || rawProducts.length > 500) {
        res.status(400).json({ error: 'Provide between 1 and 500 products to sync.' });
        return;
      }

      const rows = rawProducts.map((p) => sanitizeProductRowForSupabase(p));
      const client = getRequiredAdminSupabaseClient(res, 'sync products');
      if (!client) return;

      const { data, error } = await client
        .from('products')
        .upsert(rows, { onConflict: 'id' })
        .select('*');
      if (error) {
        console.error('Supabase bulk sync products error:', error);
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }

      res.json({ ok: true, synced: rows.length, products: data || rows });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to sync products to Supabase.';
      res.status(400).json({ error: message });
    }
  }
);

app.post(
  '/api/admin/supabase/products/bulk-delete',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req, res) => {
    try {
      const rawIds = (req.body as { ids?: unknown[] })?.ids;
      if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 1000) {
        res.status(400).json({ error: 'Provide between 1 and 1000 product IDs to delete.' });
        return;
      }
      const ids = rawIds
        .map((val) => String(val || '').trim())
        .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id));
      if (ids.length === 0) {
        res.status(400).json({ error: 'No valid product IDs provided.' });
        return;
      }

      const client = getRequiredAdminSupabaseClient(res, 'delete products');
      if (!client) return;

      const { error } = await client.from('products').delete().in('id', ids);
      if (error) {
        console.error('Supabase bulk delete products error:', error);
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }

      res.json({ ok: true, deleted: ids.length });
    } catch (error) {
      handleInternalError(res, 'POST /api/admin/supabase/products/bulk-delete', error);
    }
  }
);

app.delete(
  '/api/admin/supabase/products/:id',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
        res.status(400).json({ error: 'Invalid product ID.' });
        return;
      }

      const client = getRequiredAdminSupabaseClient(res, 'delete products');
      if (!client) return;

      const { error } = await client.from('products').delete().eq('id', id);
      if (error) {
        console.error('Supabase delete product error:', error);
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }

      res.json({ ok: true });
    } catch (error) {
      handleInternalError(res, 'DELETE /api/admin/supabase/products/:id', error);
    }
  }
);

app.post(
  '/api/admin/categories/sync',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req, res) => {
    try {
      const rawCategories = (req.body as { categories?: Array<Record<string, unknown>> })?.categories;
      if (!Array.isArray(rawCategories) || rawCategories.length === 0 || rawCategories.length > 100) {
        res.status(400).json({ error: 'Provide between 1 and 100 categories to sync.' });
        return;
      }

      const now = new Date().toISOString();
      const rows = rawCategories.map((cat, idx) => {
        const name = String(cat.name || '').trim().slice(0, 120);
        const slug = String(cat.slug || '').trim().toLowerCase().slice(0, 80);
        if (!name || !slug || !/^[a-z0-9-]+$/.test(slug)) {
          throw new Error(`Invalid category entry at position ${idx + 1}.`);
        }
        const imageUrl = String(cat.image_url || cat.image || '').trim();
        return {
          name,
          slug,
          description: String(cat.description || '').trim().slice(0, 1000),
          image_url: imageUrl && isSafeProductImageUrl(imageUrl) ? imageUrl : '',
          display_order: Number.isFinite(Number(cat.display_order))
            ? Math.max(0, Math.floor(Number(cat.display_order)))
            : idx,
          is_active: cat.is_active !== false,
          updated_at: now,
        };
      });

      const client = getRequiredAdminSupabaseClient(res, 'sync categories');
      if (!client) return;

      const { data, error } = await client
        .from('product_categories')
        .upsert(rows, { onConflict: 'slug' })
        .select('*');

      if (error) {
        console.error('Supabase sync categories error:', error);
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }

      res.json({ ok: true, synced: rows.length, categories: data || rows });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to sync categories to Supabase.';
      res.status(400).json({ error: message });
    }
  }
);

// Serve uploaded product media stored in Firestore productMedia collection
app.get('/api/media/:id', mediaLimiter, async (req, res) => {
  try {
    const id = String(req.params.id || '');
    if (!id || !/^[a-zA-Z0-9_-]{3,128}$/.test(id)) {
      res.status(400).send('Invalid media ID');
      return;
    }

    const url = getFirestoreDocUrl('productMedia', id);
    const upstream = await fetch(url);
    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).send('Media not found');
      return;
    }

    const docJson = (await upstream.json()) as {
      fields?: {
        dataUrl?: { stringValue?: string };
        mimeType?: { stringValue?: string };
      };
    };

    const dataUrl = docJson.fields?.dataUrl?.stringValue;
    const rawMime = docJson.fields?.mimeType?.stringValue || 'image/jpeg';
    const mimeType = ALLOWED_MEDIA_MIME_TYPES.has(rawMime) ? rawMime : 'image/jpeg';

    if (!dataUrl || !/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) {
      res.status(404).send('Media content unavailable');
      return;
    }

    const base64Data = dataUrl.split(',')[1];
    const buffer = Buffer.from(base64Data, 'base64');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buffer);
  } catch (error) {
    console.error('Media serve error:', error);
    res.status(500).send('Failed to load media');
  }
});

// Multi-turn Gift Concierge Chatbot (fixed server-side instruction + rate limit)
app.post('/api/gemini/chat', requireTrustedOrigin, chatLimiter, async (req, res) => {
  try {
    const { messages, model } = req.body as {
      messages?: Array<{ role: 'user' | 'model'; text: string }>;
      model?: string;
    };

    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 30) {
      res.status(400).json({ error: 'messages must be a non-empty array (max 30 turns).' });
      return;
    }

    const requestedModel = model && ALLOWED_CHAT_MODELS.has(model) ? model : 'gemini-4-hydrogen';
    const lastMessage = messages[messages.length - 1];
    if (
      !lastMessage ||
      lastMessage.role !== 'user' ||
      typeof lastMessage.text !== 'string' ||
      !lastMessage.text.trim()
    ) {
      res.status(400).json({ error: 'The latest message must be a non-empty user turn.' });
      return;
    }

    const history = messages.slice(0, -1).map((m) => ({
      role: m.role === 'model' ? ('model' as const) : ('user' as const),
      parts: [{ text: String(m.text || '').slice(0, 2000) }],
    }));

    const ai = getGeminiClient();

    const runChat = async (targetModel: string) => {
      const chat = ai.chats.create({
        model: targetModel,
        history,
        config: {
          systemInstruction: FIXED_CONCIERGE_INSTRUCTION,
        },
      });
      const response = await chat.sendMessage({ message: lastMessage.text.slice(0, 2000) });
      return response.text ?? '';
    };

    let modelUsed = requestedModel;
    let fallbackFrom: string | undefined;
    let replyText = '';

    try {
      replyText = await runChat(requestedModel);
    } catch (err) {
      if (
        (requestedModel === 'gemini-4-argon' || requestedModel === 'gemini-4-carbon') &&
        (isPaidTierRestrictionError(err) || isTransientUnavailableError(err))
      ) {
        fallbackFrom = requestedModel;
        modelUsed = 'gemini-4-hydrogen';
        try {
          replyText = await runChat(modelUsed);
        } catch (fallbackErr) {
          if (isTransientUnavailableError(fallbackErr)) {
            modelUsed = 'gemini-3.1-flash-lite';
            replyText = await runChat(modelUsed);
          } else {
            throw fallbackErr;
          }
        }
      } else if (requestedModel !== 'gemini-3.1-flash-lite' && isTransientUnavailableError(err)) {
        fallbackFrom = requestedModel;
        modelUsed = 'gemini-3.1-flash-lite';
        replyText = await runChat(modelUsed);
      } else {
        throw err;
      }
    }

    res.json({
      text: replyText,
      modelUsed,
      fallbackFrom,
    });
  } catch (error) {
    handleInternalError(res, 'POST /api/gemini/chat', error);
  }
});

// Image Analysis using gemini-4-argon
app.post('/api/gemini/analyze-image', requireTrustedOrigin, visionLimiter, async (req, res) => {
  try {
    const { imageBase64, mimeType, focusNote } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      focusNote?: string;
    };

    if (!imageBase64 || !mimeType || !ALLOWED_VISION_MIME_TYPES.has(mimeType)) {
      res.status(400).json({ error: 'Valid JPEG, PNG, or WebP imageBase64 and mimeType are required.' });
      return;
    }

    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    if (!cleanBase64 || cleanBase64.length > 7_000_000) {
      res.status(400).json({ error: 'Image must be 5 MB or smaller.' });
      return;
    }

    const ai = getGeminiClient();
    const safeFocus = typeof focusNote === 'string' ? focusNote.trim().slice(0, 200) : '';

    const analysisPrompt =
      'Analyze this image as the head gift stylist at Gift Gallery in Andheri East, Mumbai. Identify the visual mood, color palette, likely gifting occasion or recipient personality, ideal wrapping presentation, and which 1-2 Gift Gallery category slugs fit best from: birthday-gifts, books-stationery, anniversary-romantic, wedding-gifts, festival-gifts, baby-kids, personalized, corporate-gifts, hampers, home-decor, kitchen-dining. Also compose a warm two-sentence greeting card message inspired by the photo.' +
      (safeFocus ? ` Shopper note: ${safeFocus}` : '');

    const runVision = async (targetModel: string) => {
      const response = await ai.models.generateContent({
        model: targetModel,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            { text: analysisPrompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              aestheticSummary: {
                type: Type.STRING,
                description: 'Concise 2-sentence description of the mood, textures, and color palette observed.',
              },
              occasionFit: {
                type: Type.STRING,
                description: 'Best matching occasion and recipient profile.',
              },
              wrappingRecommendation: {
                type: Type.STRING,
                description: 'Specific ribbon, paper, box, or tag presentation pairing.',
              },
              recommendedCategorySlugs: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description:
                  'One or two matching slugs from: birthday-gifts, books-stationery, anniversary-romantic, wedding-gifts, festival-gifts, baby-kids, personalized, corporate-gifts, hampers, home-decor, kitchen-dining.',
              },
              giftNoteSuggestion: {
                type: Type.STRING,
                description: 'A heartfelt 2-sentence gift card note inspired by the photo.',
              },
              detailedGuidance: {
                type: Type.STRING,
                description: 'Practical curation advice explaining why these selections elevate the gift.',
              },
            },
            required: [
              'aestheticSummary',
              'occasionFit',
              'wrappingRecommendation',
              'recommendedCategorySlugs',
              'giftNoteSuggestion',
              'detailedGuidance',
            ],
          },
        },
      });
      return JSON.parse((response.text ?? '{}').trim());
    };

    let modelUsed = 'gemini-4-argon';
    let fallbackFrom: string | undefined;
    let analysis;

    try {
      analysis = await runVision('gemini-4-argon');
    } catch (err) {
      if (isPaidTierRestrictionError(err) || isTransientUnavailableError(err)) {
        fallbackFrom = 'gemini-4-argon';
        modelUsed = 'gemini-4-hydrogen';
        try {
          analysis = await runVision('gemini-4-hydrogen');
        } catch (fallbackErr) {
          if (isTransientUnavailableError(fallbackErr)) {
            modelUsed = 'gemini-3.1-flash-lite';
            analysis = await runVision(modelUsed);
          } else {
            throw fallbackErr;
          }
        }
      } else {
        throw err;
      }
    }

    res.json({
      analysis,
      modelUsed,
      fallbackFrom,
    });
  } catch (error) {
    handleInternalError(res, 'POST /api/gemini/analyze-image', error);
  }
});

// Text-to-Speech using gemini-3.8-flash-tts (requires v1beta for speechMetadata & speechConfig)
app.post('/api/gemini/tts', requireTrustedOrigin, ttsLimiter, async (req, res) => {
  try {
    const { text, voiceName } = req.body as {
      text?: string;
      voiceName?: string;
    };

    const cleanText = (typeof text === 'string' ? text : '').trim();
    if (!cleanText) {
      res.status(400).json({ error: 'text is required for speech synthesis.' });
      return;
    }

    const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
    const selectedVoice = voiceName && allowedVoices.has(voiceName) ? voiceName : 'Kore';
    const fixedStyle = 'Warm, poised luxury boutique concierge reading clearly and affectionately';

    const ai = getGeminiClient('v1beta');

    const synthesizeWithModel = async (targetModel: string) => {
      const response = await ai.models.generateContent({
        model: targetModel,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText.slice(0, 1000),
                speechMetadata: {
                  style: fixedStyle,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: selectedVoice,
              },
            },
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const inlineData = parts.find((part) => Boolean(part.inlineData?.data))?.inlineData;
      return {
        audioBase64: inlineData?.data,
        mimeType: inlineData?.mimeType || 'audio/wav',
      };
    };

    let modelUsed = 'gemini-3.8-flash-tts';
    let synthesized;

    try {
      synthesized = await synthesizeWithModel(modelUsed);
    } catch (err) {
      if (isPaidTierRestrictionError(err) || isTransientUnavailableError(err)) {
        modelUsed = 'gemini-3.8-flash-lite-tts';
        synthesized = await synthesizeWithModel(modelUsed);
      } else {
        throw err;
      }
    }

    if (!synthesized?.audioBase64) {
      res.status(502).json({ error: `No audio data was returned by ${modelUsed}.` });
      return;
    }

    res.json({
      audioBase64: synthesized.audioBase64,
      mimeType: synthesized.mimeType,
      modelUsed,
      voiceName: selectedVoice,
    });
  } catch (error) {
    handleInternalError(res, 'POST /api/gemini/tts', error);
  }
});

// ============================================================================
// Secure E-Commerce APIs (UPI Only — ₹0 Delivery Charges)
// ============================================================================

const ORDER_STATUSES = new Set([
  'pending',
  'confirmed',
  'packed',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
]);
const ADMIN_VERIFY_PAYMENT_STATUSES = new Set(['paid', 'rejected', 'failed', 'refunded']);
const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/;
const UTR_REGEX = /^[a-zA-Z0-9._-]{6,40}$/;
const ORDER_NUMBER_REGEX = /^[A-Za-z0-9-]{4,40}$/;
const PINCODE_REGEX = /^[A-Za-z0-9\s-]{4,12}$/;

function isDummyRepeatedValue(val: string): boolean {
  const cleaned = val.trim();
  return cleaned.length >= 6 && /^([a-zA-Z0-9._-])\1+$/.test(cleaned);
}

// Public read: active product categories
app.get('/api/categories', mediaLimiter, async (_req, res) => {
  try {
    const { client } = getSupabaseClient('public');
    const { data, error } = await client
      .from('product_categories')
      .select('id, name, slug, parent_id, description, image_url, display_order, is_active')
      .eq('is_active', true)
      .order('display_order', { ascending: true });

    if (error) {
      res.status(502).json({ error: formatSupabaseError(error, false) });
      return;
    }
    res.json({ categories: data || [] });
  } catch (error) {
    handleInternalError(res, 'GET /api/categories', error);
  }
});

// Public read: store UPI payment settings (COD permanently disabled)
app.get('/api/payment-settings', mediaLimiter, async (_req, res) => {
  try {
    const { client } = getSupabaseClient('public');
    const { data, error } = await client
      .from('store_payment_settings')
      .select(
        'id, payee_name, primary_upi_id, secondary_upi_id, secondary_payee_name, qr_image_url, instructions, enable_upi, enable_cod, updated_at'
      )
      .eq('id', 'default')
      .maybeSingle();

    if (error) {
      res.status(502).json({ error: formatSupabaseError(error, false) });
      return;
    }
    res.json({
      settings: data
        ? { ...data, enable_cod: false }
        : {
            id: 'default',
            payee_name: 'Gift Gallery',
            primary_upi_id: '',
            secondary_upi_id: '',
            secondary_payee_name: '',
            qr_image_url: '',
            instructions: '',
            enable_upi: false,
            enable_cod: false,
          },
    });
  } catch (error) {
    handleInternalError(res, 'GET /api/payment-settings', error);
  }
});

// Admin: configure live UPI IDs & payment instructions (COD permanently disabled)
app.put(
  '/api/admin/payment-settings',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const client = getRequiredAdminSupabaseClient(res, 'update payment settings');
      if (!client) return;

      const body = (req.body || {}) as Record<string, unknown>;
      const payeeName = String(body.payeeName || 'Gift Gallery').trim().slice(0, 120);
      const primaryUpiId = String(body.primaryUpiId || '').trim().slice(0, 128);
      const secondaryUpiId = String(body.secondaryUpiId || '').trim().slice(0, 128);
      const secondaryPayeeName = String(body.secondaryPayeeName || '').trim().slice(0, 120);
      const qrImageUrl = String(body.qrImageUrl || '').trim().slice(0, 2048);
      const instructions = String(body.instructions || '').trim().slice(0, 1000);
      const enableUpi = Boolean(body.enableUpi);
      const enableCod = false;

      if (payeeName.length < 2) {
        res.status(400).json({ error: 'Payee name must be at least 2 characters.' });
        return;
      }
      if (!enableUpi) {
        res.status(400).json({ error: 'UPI payment must remain enabled for checkout.' });
        return;
      }
      if (primaryUpiId && !UPI_ID_REGEX.test(primaryUpiId)) {
        res.status(400).json({ error: 'Primary UPI ID format is invalid (expected e.g. name@bank).' });
        return;
      }
      if (secondaryUpiId && !UPI_ID_REGEX.test(secondaryUpiId)) {
        res.status(400).json({ error: 'Secondary UPI ID format is invalid (expected e.g. name@bank).' });
        return;
      }
      if (enableUpi && !primaryUpiId) {
        res.status(400).json({ error: 'Provide a valid Primary UPI ID before enabling UPI payments.' });
        return;
      }
      if (qrImageUrl && !isSafeProductImageUrl(qrImageUrl)) {
        res.status(400).json({ error: 'QR image URL must be a safe http(s) or relative path.' });
        return;
      }

      const actorEmail = req.authUser?.email || 'admin';
      const { data, error } = await client
        .from('store_payment_settings')
        .upsert(
          {
            id: 'default',
            payee_name: payeeName,
            primary_upi_id: primaryUpiId,
            secondary_upi_id: secondaryUpiId,
            secondary_payee_name: secondaryPayeeName,
            qr_image_url: qrImageUrl,
            instructions,
            enable_upi: enableUpi,
            enable_cod: false,
            updated_by: actorEmail,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        )
        .select('*')
        .single();

      if (error) {
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }

      await client.from('admin_audit_logs').insert({
        actor_email: actorEmail,
        action: 'update_payment_settings',
        entity_type: 'store_payment_settings',
        entity_id: 'default',
        metadata: { enableUpi, enableCod, hasPrimaryUpi: Boolean(primaryUpiId) },
      });

      res.json({ settings: data });
    } catch (error) {
      handleInternalError(res, 'PUT /api/admin/payment-settings', error);
    }
  }
);

// Authenticated Customer Checkout: server-authoritative pricing, stock, UPI validation, atomic RPC
app.post(
  '/api/orders',
  requireTrustedOrigin,
  checkoutLimiter,
  requireAuthenticatedUser,
  async (req: AuthenticatedRequest, res) => {
    try {
      const client = getRequiredAdminSupabaseClient(res, 'process customer checkout');
      if (!client) return;

      const authUser = req.authUser!;
      if (!authUser.uid) {
        res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
        return;
      }
      const verifiedEmail = authUser.emailVerified ? authUser.email.trim().toLowerCase() : '';
      if (!verifiedEmail || !EMAIL_REGEX.test(verifiedEmail) || verifiedEmail.length > 180) {
        res.status(403).json({
          error: 'Please verify your account email address before placing an order.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;

      const customerName = String(body.customerName || '').trim();
      const customerPhone = String(body.customerPhone || '').trim();
      const shippingAddress = String(body.shippingAddress || '').trim();
      const shippingCity = String(body.shippingCity || '').trim();
      const shippingState = String(body.shippingState || '').trim().slice(0, 100);
      const shippingPincode = String(body.shippingPincode || '').trim();
      const paymentMethod = String(body.paymentMethod || '').trim().toUpperCase();
      const orderNotes = String(body.orderNotes || '').trim().slice(0, 1000);
      const rawPoints = Number(body.pointsToRedeem ?? 0);
      if (!Number.isFinite(rawPoints) || !Number.isInteger(rawPoints) || rawPoints < 0 || rawPoints > 1_000_000) {
        res.status(400).json({ error: 'Invalid loyalty points value.' });
        return;
      }
      if (rawPoints > 0 && rawPoints < 10) {
        res.status(400).json({ error: 'Minimum 10 loyalty points are required to redeem.' });
        return;
      }
      const pointsToRedeem = rawPoints;

      if (customerName.length < 2 || customerName.length > 120) {
        res.status(400).json({ error: 'Please enter a valid recipient full name (2–120 characters).' });
        return;
      }
      if (!PHONE_REGEX.test(customerPhone)) {
        res.status(400).json({ error: 'Please enter a valid contact phone number.' });
        return;
      }
      if (shippingAddress.length < 4 || shippingAddress.length > 400) {
        res.status(400).json({ error: 'Please enter a complete delivery address.' });
        return;
      }
      if (shippingCity.length < 2 || shippingCity.length > 100) {
        res.status(400).json({ error: 'Please enter a valid delivery city.' });
        return;
      }
      if (!PINCODE_REGEX.test(shippingPincode)) {
        res.status(400).json({ error: 'Please enter a valid postal / PIN code.' });
        return;
      }
      if (paymentMethod === 'COD') {
        res.status(400).json({
          error: 'Cash on Delivery (COD) is no longer available. Pay securely by UPI. Delivery is free.',
        });
        return;
      }
      if (paymentMethod !== 'UPI') {
        res.status(400).json({
          error: 'Only UPI payments are accepted. Pay securely by UPI. Delivery is free.',
        });
        return;
      }

      // Validate & merge cart items — NEVER accept client-supplied prices, discounts, or totals
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (rawItems.length === 0 || rawItems.length > 50) {
        res.status(400).json({ error: 'Cart must contain between 1 and 50 items.' });
        return;
      }

      const mergedItems = new Map<
        string,
        { productId: string; quantity: number; giftWrap: boolean; giftMessage: string }
      >();

      for (const rawItem of rawItems) {
        if (!rawItem || typeof rawItem !== 'object') {
          res.status(400).json({ error: 'Invalid item format in cart.' });
          return;
        }
        const entry = rawItem as Record<string, unknown>;
        const productId = String(entry.productId || entry.id || '').trim();
        const quantity = Math.floor(Number(entry.quantity));
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(productId)) {
          res.status(400).json({ error: 'Invalid product ID in cart.' });
          return;
        }
        if (!Number.isFinite(quantity) || quantity < 1 || quantity > 50) {
          res.status(400).json({ error: 'Item quantity must be an integer between 1 and 50.' });
          return;
        }
        const giftWrap = Boolean(entry.giftWrap);
        const giftMessage = String(entry.giftMessage || '').trim().slice(0, 500);
        const existing = mergedItems.get(productId);
        if (existing) {
          const nextQty = existing.quantity + quantity;
          if (nextQty > 50) {
            res.status(400).json({ error: 'Maximum quantity per product is 50 units.' });
            return;
          }
          existing.quantity = nextQty;
          existing.giftWrap = existing.giftWrap || giftWrap;
          if (!existing.giftMessage && giftMessage) existing.giftMessage = giftMessage;
        } else {
          mergedItems.set(productId, { productId, quantity, giftWrap, giftMessage });
        }
      }

      let upiTarget: 'primary' | 'alternate' | null = null;
      let utrNumber: string | null = null;
      let paymentProofUrl = '';

      if (paymentMethod === 'UPI') {
        upiTarget = body.upiTarget === 'alternate' ? 'alternate' : 'primary';
        const rawUtr = String(body.utrNumber || '').trim();
        if (!UTR_REGEX.test(rawUtr) || isDummyRepeatedValue(rawUtr)) {
          res.status(400).json({
            error: 'Please enter a valid UPI UTR / transaction reference number (6–40 alphanumeric characters).',
          });
          return;
        }
        utrNumber = rawUtr;
        const rawProof = String(body.paymentProofUrl || '').trim();
        if (rawProof) {
          if (!isSafePaymentProofUrl(rawProof)) {
            res.status(400).json({ error: 'Payment proof reference must be a valid proof:proof_... reference.' });
            return;
          }
          paymentProofUrl = rawProof;
        }
      }

      // Match customer strictly by authenticated sign-in account ID (never by request-body email)
      const isSupabaseUuid = UUID_REGEX.test(authUser.uid);
      let matchedCustomer: {
        id: string;
        email: string;
        external_uid: string | null;
        auth_user_id: string | null;
      } | null = null;

      const { data: customerByExternalUid, error: customerLookupError } = await client
        .from('customers')
        .select('id, email, external_uid, auth_user_id')
        .eq('external_uid', authUser.uid)
        .maybeSingle();

      if (customerLookupError) {
        res.status(502).json({ error: formatSupabaseError(customerLookupError, true) });
        return;
      }

      if (customerByExternalUid) {
        matchedCustomer = customerByExternalUid;
      } else if (isSupabaseUuid) {
        const { data: customerByAuthId, error: authLookupError } = await client
          .from('customers')
          .select('id, email, external_uid, auth_user_id')
          .eq('auth_user_id', authUser.uid)
          .maybeSingle();
        if (authLookupError) {
          res.status(502).json({ error: formatSupabaseError(authLookupError, true) });
          return;
        }
        if (customerByAuthId) {
          matchedCustomer = customerByAuthId;
        }
      }

      if (matchedCustomer) {
        const storedEmail = String(matchedCustomer.email || '').trim();
        if (storedEmail !== verifiedEmail || !matchedCustomer.external_uid) {
          const { error: syncCustomerError } = await client
            .from('customers')
            .update({
              email: verifiedEmail,
              ...(matchedCustomer.external_uid ? {} : { external_uid: authUser.uid }),
            })
            .eq('id', matchedCustomer.id);
          if (syncCustomerError) {
            if (syncCustomerError.code === '23505') {
              res.status(409).json({
                error: 'This verified email is already linked to another customer account.',
              });
              return;
            }
            res.status(502).json({ error: formatSupabaseError(syncCustomerError, true) });
            return;
          }
        }
      } else {
        const { data: conflictingEmailCustomer, error: emailConflictError } = await client
          .from('customers')
          .select('id')
          .eq('email', verifiedEmail)
          .maybeSingle();
        if (emailConflictError) {
          res.status(502).json({ error: formatSupabaseError(emailConflictError, true) });
          return;
        }
        if (conflictingEmailCustomer) {
          res.status(409).json({
            error: 'A customer profile with this email belongs to a different sign-in account.',
          });
          return;
        }
      }

      const { data, error } = await client.rpc('create_ecommerce_order', {
        p_external_user_id: authUser.uid,
        p_auth_user_id: matchedCustomer?.auth_user_id ?? null,
        p_customer_name: customerName,
        p_customer_email: verifiedEmail,
        p_customer_phone: customerPhone,
        p_shipping_address: shippingAddress,
        p_shipping_city: shippingCity,
        p_shipping_state: shippingState,
        p_shipping_pincode: shippingPincode,
        p_payment_method: paymentMethod,
        p_items: Array.from(mergedItems.values()),
        p_points_to_redeem: pointsToRedeem,
        p_order_notes: orderNotes,
        p_upi_target: upiTarget,
        p_utr_number: utrNumber,
        p_payment_proof_url: paymentProofUrl,
      });

      if (error) {
        console.error('Supabase create_ecommerce_order RPC error:', error);
        if (error.code === '23505' || (error.message || '').includes('idx_payments_unique_active_utr')) {
          res.status(409).json({
            error: 'This UPI UTR reference number has already been submitted for another order.',
          });
          return;
        }
        if (error.code === 'P0001') {
          const messageText = typeof error.message === 'string' ? error.message.trim() : '';
          res.status(400).json({ error: messageText || 'Unable to process order.' });
          return;
        }
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }

      res.status(201).json({ order: data });
    } catch (error) {
      handleInternalError(res, 'POST /api/orders', error);
    }
  }
);

// Authenticated Customer: read authoritative Supabase loyalty balance & saved shipping details
app.get(
  '/api/customers/me',
  requireTrustedOrigin,
  orderReadLimiter,
  requireAuthenticatedUser,
  async (req: AuthenticatedRequest, res) => {
    try {
      const client = getRequiredAdminSupabaseClient(res, 'load customer profile');
      if (!client) return;

      const authUser = req.authUser!;
      const verifiedEmail = authUser.emailVerified ? authUser.email.trim().toLowerCase() : '';
      if (!verifiedEmail || !EMAIL_REGEX.test(verifiedEmail) || verifiedEmail.length > 180) {
        res.status(403).json({
          error: 'Please verify your account email address to view your profile.',
        });
        return;
      }

      const customerCols =
        'id, full_name, email, phone, address_line, city, state, pincode, loyalty_points, lifetime_points_earned';
      let customer: Record<string, unknown> | null = null;

      if (authUser.uid) {
        const { data, error } = await client
          .from('customers')
          .select(customerCols)
          .eq('external_uid', authUser.uid)
          .maybeSingle();
        if (error) {
          res.status(502).json({ error: formatSupabaseError(error, true) });
          return;
        }
        if (data) customer = data;
      }

      if (!customer && authUser.uid && UUID_REGEX.test(authUser.uid)) {
        const { data, error } = await client
          .from('customers')
          .select(customerCols)
          .eq('auth_user_id', authUser.uid)
          .maybeSingle();
        if (error) {
          res.status(502).json({ error: formatSupabaseError(error, true) });
          return;
        }
        if (data) customer = data;
      }

      if (!customer && verifiedEmail) {
        const { data, error } = await client
          .from('customers')
          .select(customerCols)
          .eq('email', verifiedEmail)
          .is('external_uid', null)
          .is('auth_user_id', null)
          .maybeSingle();
        if (error) {
          res.status(502).json({ error: formatSupabaseError(error, true) });
          return;
        }
        if (data) customer = data;
      }

      res.json({
        customer: {
          loyaltyPoints: Math.max(0, Math.floor(Number(customer?.loyalty_points ?? 0))),
          lifetimePointsEarned: Math.max(0, Math.floor(Number(customer?.lifetime_points_earned ?? 0))),
          fullName: String(customer?.full_name || ''),
          phone: String(customer?.phone || ''),
          addressLine: String(customer?.address_line || ''),
          city: String(customer?.city || ''),
          state: String(customer?.state || ''),
          pincode: String(customer?.pincode || ''),
        },
      });
    } catch (error) {
      handleInternalError(res, 'GET /api/customers/me', error);
    }
  }
);

// Authenticated Customer: list strictly own orders (never returns other customers' orders)
app.get(
  '/api/orders/my',
  requireTrustedOrigin,
  orderReadLimiter,
  requireAuthenticatedUser,
  async (req: AuthenticatedRequest, res) => {
    try {
      const client = getRequiredAdminSupabaseClient(res, 'load customer orders');
      if (!client) return;

      const authUser = req.authUser!;
      let query = client
        .from('orders')
        .select('*, order_items(*), payments(*), order_status_history(*)');

      if (UUID_REGEX.test(authUser.uid)) {
        query = query.or(`external_user_id.eq.${authUser.uid},auth_user_id.eq.${authUser.uid}`);
      } else {
        query = query.eq('external_user_id', authUser.uid);
      }

      const { data, error } = await query
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) {
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }
      res.json({ orders: data || [] });
    } catch (error) {
      handleInternalError(res, 'GET /api/orders/my', error);
    }
  }
);

// Authenticated Customer or Admin: track a single order by orderNumber or UUID with strict ownership check
app.get(
  '/api/orders/:orderNumber/track',
  requireTrustedOrigin,
  orderTrackingLimiter,
  requireAuthenticatedUser,
  async (req: AuthenticatedRequest, res) => {
    try {
      const rawIdentifier = String(req.params.orderNumber || '').trim().replace(/^#/, '');
      const isUuid = UUID_REGEX.test(rawIdentifier);
      if (!isUuid && !ORDER_NUMBER_REGEX.test(rawIdentifier)) {
        res.status(400).json({ error: 'Invalid order number format (e.g. GG-2026-01001).' });
        return;
      }

      const client = getRequiredAdminSupabaseClient(res, 'track orders');
      if (!client) return;

      const authUser = req.authUser!;
      const baseQuery = client
        .from('orders')
        .select('*, order_items(*), payments(*), order_status_history(*)');

      const { data, error } = await (
        isUuid
          ? baseQuery.eq('id', rawIdentifier)
          : baseQuery.eq('order_number', rawIdentifier.toUpperCase())
      ).maybeSingle();

      if (error) {
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }
      if (!data) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const isOwner =
        data.external_user_id === authUser.uid ||
        (Boolean(data.auth_user_id) && data.auth_user_id === authUser.uid);
      if (!isOwner && !(await isVerifiedActiveAdmin(authUser))) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      res.json({ order: data });
    } catch (error) {
      handleInternalError(res, 'GET /api/orders/:orderNumber/track', error);
    }
  }
);

// Admin: list all store orders with items, payments, and tracking history
app.get(
  '/api/admin/orders',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (_req, res) => {
    try {
      const client = getRequiredAdminSupabaseClient(res, 'manage orders');
      if (!client) return;

      const { data, error } = await client
        .from('orders')
        .select('*, order_items(*), payments(*), order_status_history(*)')
        .order('created_at', { ascending: false })
        .limit(250);

      if (error) {
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }
      res.json({ orders: data || [] });
    } catch (error) {
      handleInternalError(res, 'GET /api/admin/orders', error);
    }
  }
);

// Admin: update order fulfillment status & tracking metadata
app.patch(
  '/api/admin/orders/:id/status',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid order ID.' });
        return;
      }

      const client = getRequiredAdminSupabaseClient(res, 'update order status');
      if (!client) return;

      const body = (req.body || {}) as Record<string, unknown>;
      const orderStatus = String(body.orderStatus || '').trim().toLowerCase();
      if (!ORDER_STATUSES.has(orderStatus)) {
        res.status(400).json({ error: 'Invalid order status.' });
        return;
      }

      const courierName =
        typeof body.courierName === 'string' ? body.courierName.trim().slice(0, 100) : undefined;
      const trackingNumber =
        typeof body.trackingNumber === 'string' ? body.trackingNumber.trim().slice(0, 120) : undefined;
      const estimatedDeliveryDate =
        typeof body.estimatedDeliveryDate === 'string' && DATE_REGEX.test(body.estimatedDeliveryDate.trim())
          ? body.estimatedDeliveryDate.trim()
          : undefined;
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';
      const location = typeof body.location === 'string' ? body.location.trim().slice(0, 160) : '';

      const updates: Record<string, unknown> = {
        order_status: orderStatus,
        updated_at: new Date().toISOString(),
      };
      if (courierName !== undefined) updates.courier_name = courierName;
      if (trackingNumber !== undefined) updates.tracking_number = trackingNumber;
      if (estimatedDeliveryDate !== undefined) updates.estimated_delivery_date = estimatedDeliveryDate;
      if (orderStatus === 'delivered') updates.delivered_at = new Date().toISOString();

      const { data: existingOrder, error: fetchErr } = await client
        .from('orders')
        .select('id, order_number, order_status')
        .eq('id', id)
        .maybeSingle();

      if (fetchErr) {
        res.status(502).json({ error: formatSupabaseError(fetchErr, true) });
        return;
      }
      if (!existingOrder) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const { data, error } = await client
        .from('orders')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }

      const actorEmail = req.authUser?.email || 'admin';
      if (note || location) {
        await client.from('order_status_history').insert({
          order_id: id,
          previous_status: existingOrder.order_status,
          new_status: orderStatus,
          note: note || `Status updated to ${orderStatus}`,
          courier_name: courierName ?? data.courier_name ?? '',
          tracking_number: trackingNumber ?? data.tracking_number ?? '',
          location,
          changed_by: actorEmail,
          changed_by_role: 'admin',
        });
      }

      await client.from('admin_audit_logs').insert({
        actor_email: actorEmail,
        action: 'update_order_status',
        entity_type: 'order',
        entity_id: id,
        metadata: {
          orderNumber: existingOrder.order_number,
          previousStatus: existingOrder.order_status,
          newStatus: orderStatus,
          courierName: courierName ?? null,
          trackingNumber: trackingNumber ?? null,
        },
      });

      res.json({ order: data });
    } catch (error) {
      handleInternalError(res, 'PATCH /api/admin/orders/:id/status', error);
    }
  }
);

// Admin: verify UPI payment (or confirm COD collection) atomically via server-only RPC
app.patch(
  '/api/admin/payments/:id/verify',
  requireTrustedOrigin,
  adminSupabaseLimiter,
  requireAdminAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!UUID_REGEX.test(id)) {
        res.status(400).json({ error: 'Invalid payment ID.' });
        return;
      }

      const client = getRequiredAdminSupabaseClient(res, 'verify payments');
      if (!client) return;

      const body = (req.body || {}) as Record<string, unknown>;
      const paymentStatus = String(body.paymentStatus || '').trim().toLowerCase();
      if (!ADMIN_VERIFY_PAYMENT_STATUSES.has(paymentStatus)) {
        res.status(400).json({
          error: 'paymentStatus must be one of: paid, rejected, failed, refunded.',
        });
        return;
      }

      const adminNote = String(body.adminNote || '').trim().slice(0, 500);
      let codCollectedAmount: number | null = null;
      if (body.codCollectedAmount !== undefined && body.codCollectedAmount !== null && body.codCollectedAmount !== '') {
        const parsed = Number(body.codCollectedAmount);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10_000_000) {
          res.status(400).json({ error: 'Invalid COD collected amount.' });
          return;
        }
        codCollectedAmount = Math.round(parsed * 100) / 100;
      }

      const actorEmail = req.authUser?.email || 'admin';
      const { data, error } = await client.rpc('verify_ecommerce_payment', {
        p_payment_id: id,
        p_next_status: paymentStatus,
        p_admin_email: actorEmail,
        p_admin_note: adminNote,
        p_cod_collected_amount: codCollectedAmount,
      });

      if (error) {
        console.error('Supabase verify_ecommerce_payment RPC error:', error);
        if (error.code === 'P0001') {
          const messageText = typeof error.message === 'string' ? error.message.trim() : '';
          res.status(400).json({ error: messageText || 'Unable to verify payment.' });
          return;
        }
        res.status(502).json({ error: formatSupabaseError(error, true) });
        return;
      }

      res.json({ result: data });
    } catch (error) {
      handleInternalError(res, 'PATCH /api/admin/payments/:id/verify', error);
    }
  }
);

interface ServerSeoSettings {
  siteName?: string;
  siteTitle?: string;
  metaDescription?: string;
  keywords?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  twitterCard?: string;
  canonicalBaseUrl?: string;
  robots?: string;
}

let cachedSeoData: { expiresAt: number; data: ServerSeoSettings | null } = {
  expiresAt: 0,
  data: null,
};

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(val: string): string {
  return val.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function getServerSeoSettings(): Promise<ServerSeoSettings | null> {
  const now = Date.now();
  if (cachedSeoData.expiresAt > now) {
    return cachedSeoData.data;
  }
  try {
    const url = getFirestoreDocUrl('settings', 'seo');
    const upstream = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (!upstream.ok) {
      cachedSeoData = { expiresAt: now + 15_000, data: null };
      return null;
    }
    const json = (await upstream.json()) as {
      fields?: Record<string, FirestoreFieldValue>;
    };
    const f = json.fields || {};
    const data: ServerSeoSettings = {
      siteName: f.siteName?.stringValue,
      siteTitle: f.siteTitle?.stringValue,
      metaDescription: f.metaDescription?.stringValue,
      keywords: f.keywords?.stringValue,
      ogTitle: f.ogTitle?.stringValue,
      ogDescription: f.ogDescription?.stringValue,
      ogImage: f.ogImage?.stringValue,
      twitterCard: f.twitterCard?.stringValue,
      canonicalBaseUrl: f.canonicalBaseUrl?.stringValue,
      robots: f.robots?.stringValue,
    };
    cachedSeoData = { expiresAt: now + 15_000, data };
    return data;
  } catch {
    cachedSeoData = { expiresAt: now + 15_000, data: null };
    return null;
  }
}

function injectDynamicSeoHtml(html: string, seo: ServerSeoSettings | null, req: Request): string {
  if (!seo) return html;

  let out = html;
  const siteTitle = seo.siteTitle?.trim();
  const metaDesc = seo.metaDescription?.trim();
  const keywords = seo.keywords?.trim();
  const ogTitle = seo.ogTitle?.trim() || siteTitle;
  const ogDesc = seo.ogDescription?.trim() || metaDesc;
  const baseUrl = (seo.canonicalBaseUrl?.trim() || resolveTrustedAppUrl(req)).replace(/\/+$/, '');
  const reqPath = req.path || '/';
  const canonicalUrl = `${baseUrl}${reqPath}`;
  const ogImageRaw = seo.ogImage?.trim();
  const ogImage = ogImageRaw && ogImageRaw.startsWith('/') ? `${baseUrl}${ogImageRaw}` : ogImageRaw;
  const twitterCard = seo.twitterCard === 'summary' ? 'summary' : 'summary_large_image';
  const robots = seo.robots === 'noindex, nofollow' ? 'noindex, nofollow' : 'index, follow';

  if (siteTitle) {
    out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(siteTitle)}</title>`);
  }
  if (metaDesc) {
    out = out.replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${escapeHtmlAttr(metaDesc)}" />`
    );
  }
  if (keywords !== undefined) {
    out = out.replace(
      /<meta\s+name="keywords"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="keywords" content="${escapeHtmlAttr(keywords)}" />`
    );
  }
  if (ogTitle) {
    out = out.replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${escapeHtmlAttr(ogTitle)}" />`
    );
    out = out.replace(
      /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:title" content="${escapeHtmlAttr(ogTitle)}" />`
    );
  }
  if (ogDesc) {
    out = out.replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${escapeHtmlAttr(ogDesc)}" />`
    );
    out = out.replace(
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:description" content="${escapeHtmlAttr(ogDesc)}" />`
    );
  }
  if (ogImage) {
    out = out.replace(
      /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />`
    );
  }
  out = out.replace(
    /<meta\s+name="twitter:card"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:card" content="${escapeHtmlAttr(twitterCard)}" />`
  );

  const hasOgUrl = /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i.test(out);
  if (hasOgUrl) {
    out = out.replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`
    );
  }
  const hasCanonical = /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i.test(out);
  if (hasCanonical) {
    out = out.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`
    );
  }

  const extraTags = [
    `<meta name="robots" content="${escapeHtmlAttr(robots)}" />`,
    seo.siteName ? `<meta property="og:site_name" content="${escapeHtmlAttr(seo.siteName)}" />` : '',
    !hasOgUrl ? `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />` : '',
    !hasCanonical ? `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />` : '',
    ogImage ? `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />` : '',
  ]
    .filter(Boolean)
    .join('\n    ');

  out = out.replace('</head>', `    ${extraTags}\n  </head>`);
  return out;
}

const KNOWN_EXACT_ROUTES = new Set<string>([
  '/',
  '/shop',
  '/gift-studio',
  '/cart',
  '/checkout',
  '/checkout/success',
  '/checkout/cancel',
  '/login',
  '/profile',
  '/track-order',
  '/wishlist',
  '/admin',
  '/about',
  '/contact',
  '/book-appointment',
  '/faq',
  '/shipping',
  '/privacy-policy',
  '/terms-of-service',
  '/terms-and-conditions',
  '/refund-policy',
]);

const STOREFRONT_CATEGORY_SLUGS = [
  'birthday-gifts',
  'books-stationery',
  'anniversary-romantic',
  'wedding-gifts',
  'festival-gifts',
  'baby-kids',
  'bags',
  'games',
  'personalized',
  'corporate-gifts',
  'hampers',
  'home-decor',
  'kitchen-dining',
];

function normalizeRoutePath(rawPath: string): string {
  const clean = (rawPath || '/').split('?')[0];
  if (clean.length > 1) {
    return clean.replace(/\/+$/, '') || '/';
  }
  return clean || '/';
}

function isKnownAppRoute(rawPath: string): boolean {
  const normalized = normalizeRoutePath(rawPath);
  if (KNOWN_EXACT_ROUTES.has(normalized)) return true;
  if (/^\/category\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(normalized)) return true;
  if (/^\/product\/[a-zA-Z0-9_-]{1,128}$/.test(normalized)) return true;
  return false;
}

function injectNotFoundSeoHtml(html: string): string {
  let out = html.replace(
    /<title>[\s\S]*?<\/title>/i,
    '<title>Page Not Found (404) | Gift Gallery</title>'
  );
  out = out.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/gi, '');
  out = out.replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/gi, '');
  if (/<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i.test(out)) {
    out = out.replace(
      /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
      '<meta name="robots" content="noindex, nofollow" />'
    );
  } else {
    out = out.replace('</head>', '    <meta name="robots" content="noindex, nofollow" />\n  </head>');
  }
  return out;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toSitemapLastmod(rawDate?: string | null): string {
  if (rawDate) {
    const parsed = new Date(rawDate);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
}

app.get('/robots.txt', (_req, res) => {
  const baseUrl = resolveTrustedAppUrl();
  const body = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api',
    'Disallow: /checkout',
    'Disallow: /cart',
    'Disallow: /profile',
    '',
    `Sitemap: ${baseUrl}/sitemap.xml`,
    '',
  ].join('\n');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(body);
});

app.get('/llms.txt', (_req, res) => {
  const baseUrl = resolveTrustedAppUrl();
  const lines = [
    '# Gift Gallery',
    '',
    '> Handcrafted personalized gifts, curated luxury gift hampers, stationery, games, luggage, and keepsakes from Andheri East, Mumbai with delivery across India.',
    '',
    '## Store Details',
    `- Website: ${baseUrl}`,
    '- Address: Shop No 1, Opp: Crescent Exotica, Charlie Gomes Chawl, Marol Village Rd, Bori Colony, Marol, Andheri East, Mumbai, Maharashtra 400059',
    '- Phone: +91 86525 35050',
    '- Email: narpatrock13@gmail.com',
    '- Hours: Monday - Sunday, 10:00 AM - 9:00 PM IST',
    '- Payment & Delivery: Pay the exact order amount by UPI, then enter the UTR (transaction reference number) to complete your order. Delivery is free.',
    '',
    '## Key Pages',
    `- [Home](${baseUrl}/): Storefront highlights, featured collections, and bestsellers.`,
    `- [Shop All Gifts](${baseUrl}/shop): Complete catalog with category, occasion, and budget filters.`,
    `- [Personalized Gifts](${baseUrl}/category/personalized): Custom engraved and photo keepsakes.`,
    `- [Gift Hampers & Combos](${baseUrl}/category/hampers): Curated gift boxes and celebration hampers.`,
    `- [AI Gift Concierge](${baseUrl}/gift-studio): Personalized gift ideas and recommendations.`,
    `- [Book an Appointment](${baseUrl}/book-appointment): Schedule an in-store or video gifting consultation.`,
    `- [Track Order](${baseUrl}/track-order): Check delivery status using an order number.`,
    `- [About Us](${baseUrl}/about): Our story and Mumbai boutique details.`,
    `- [Contact Us](${baseUrl}/contact): Store directions, phone, WhatsApp, and email support.`,
    `- [FAQs](${baseUrl}/faq): Answers on UPI payments, free delivery timelines, and customizations.`,
    `- [Shipping & Returns](${baseUrl}/shipping): Pan-India delivery timelines and replacement policy.`,
    `- [Privacy Policy](${baseUrl}/privacy-policy): Customer privacy and data protection details.`,
    `- [Terms & Conditions](${baseUrl}/terms-and-conditions): Storefront terms of service.`,
    `- [Refund Policy](${baseUrl}/refund-policy): Replacement and refund guidelines.`,
    `- [XML Sitemap](${baseUrl}/sitemap.xml): Full index of public pages, categories, and active products.`,
    '',
  ].join('\n');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(lines);
});

app.get('/sitemap.xml', mediaLimiter, async (_req, res) => {
  const baseUrl = resolveTrustedAppUrl();
  const fallbackLastmod = new Date().toISOString();
  const urlEntries = new Map<string, { loc: string; lastmod: string; changefreq: string; priority: string }>();

  const addEntry = (pathPart: string, lastmod: string, changefreq: string, priority: string) => {
    const cleanPath = pathPart === '/' ? '/' : pathPart.replace(/\/+$/, '');
    const loc = cleanPath === '/' ? `${baseUrl}/` : `${baseUrl}${cleanPath}`;
    if (!urlEntries.has(loc)) {
      urlEntries.set(loc, { loc, lastmod, changefreq, priority });
    }
  };

  const publicPages: Array<{ path: string; changefreq: string; priority: string }> = [
    { path: '/', changefreq: 'daily', priority: '1.0' },
    { path: '/shop', changefreq: 'daily', priority: '0.9' },
    { path: '/gift-studio', changefreq: 'weekly', priority: '0.7' },
    { path: '/book-appointment', changefreq: 'weekly', priority: '0.7' },
    { path: '/track-order', changefreq: 'weekly', priority: '0.5' },
    { path: '/about', changefreq: 'monthly', priority: '0.6' },
    { path: '/contact', changefreq: 'monthly', priority: '0.6' },
    { path: '/faq', changefreq: 'monthly', priority: '0.6' },
    { path: '/shipping', changefreq: 'monthly', priority: '0.5' },
    { path: '/privacy-policy', changefreq: 'yearly', priority: '0.4' },
    { path: '/terms-and-conditions', changefreq: 'yearly', priority: '0.4' },
    { path: '/refund-policy', changefreq: 'yearly', priority: '0.4' },
  ];

  for (const page of publicPages) {
    addEntry(page.path, fallbackLastmod, page.changefreq, page.priority);
  }

  const cfg = resolveSupabaseConfig();
  if (cfg) {
    try {
      const readClient = cfg.publicKey
        ? getSupabaseClient('public').client
        : getSupabaseClient('admin').client;

      // 1. Active categories from Supabase product_categories
      let catRes = await readClient
        .from('product_categories')
        .select('id, slug, parent_id, updated_at, created_at')
        .eq('is_active', true)
        .order('display_order', { ascending: true })
        .limit(500);

      if (
        catRes.error &&
        cfg.hasSecretKey &&
        (catRes.error.code === '42501' || (catRes.error.message || '').toLowerCase().includes('permission denied'))
      ) {
        catRes = await getSupabaseClient('admin')
          .client.from('product_categories')
          .select('id, slug, parent_id, updated_at, created_at')
          .eq('is_active', true)
          .order('display_order', { ascending: true })
          .limit(500);
      }

      if (!catRes.error && Array.isArray(catRes.data)) {
        const slugById = new Map<string, string>();
        for (const cat of catRes.data as Array<{ id: string; slug: string }>) {
          if (cat.id && cat.slug) slugById.set(cat.id, cat.slug);
        }
        for (const cat of catRes.data as Array<{
          id: string;
          slug: string;
          parent_id?: string | null;
          updated_at?: string | null;
          created_at?: string | null;
        }>) {
          const slug = String(cat.slug || '').trim();
          if (!/^[a-z0-9-]+$/.test(slug)) continue;
          const parentSlug = cat.parent_id ? slugById.get(cat.parent_id) : undefined;
          const catPath = parentSlug ? `/category/${parentSlug}/${slug}` : `/category/${slug}`;
          addEntry(catPath, toSitemapLastmod(cat.updated_at || cat.created_at), 'weekly', '0.8');
        }
      }

      // 2. Active products from Supabase products
      let prodRes = await readClient
        .from('products')
        .select('id, updated_at, created_at')
        .eq('status', 'active')
        .order('updated_at', { ascending: false })
        .limit(5000);

      if (
        prodRes.error &&
        cfg.hasSecretKey &&
        (prodRes.error.code === '42501' || (prodRes.error.message || '').toLowerCase().includes('permission denied'))
      ) {
        prodRes = await getSupabaseClient('admin')
          .client.from('products')
          .select('id, updated_at, created_at')
          .eq('status', 'active')
          .order('updated_at', { ascending: false })
          .limit(5000);
      }

      if (!prodRes.error && Array.isArray(prodRes.data)) {
        for (const prod of prodRes.data as Array<{
          id: string;
          updated_at?: string | null;
          created_at?: string | null;
        }>) {
          const id = String(prod.id || '').trim();
          if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) continue;
          addEntry(
            `/product/${encodeURIComponent(id)}`,
            toSitemapLastmod(prod.updated_at || prod.created_at),
            'weekly',
            '0.8'
          );
        }
      }
    } catch (err) {
      console.warn('[GET /sitemap.xml] Failed to fetch Supabase entries:', err);
    }
  }

  for (const slug of STOREFRONT_CATEGORY_SLUGS) {
    addEntry(`/category/${slug}`, fallbackLastmod, 'weekly', '0.8');
  }

  const xmlUrls = Array.from(urlEntries.values())
    .map(
      (entry) =>
        `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`
    )
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${xmlUrls}\n</urlset>\n`;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(xml);
});

app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  if (!useProductionStatic) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { hmr: false, ws: false, watch: null } : {}),
      },
      appType: 'spa',
      plugins: disableHmr
        ? [
            {
              name: 'disable-vite-client-hmr-ws',
              enforce: 'post',
              transform(code, id) {
                const cleanId = id.split('?')[0].replace(/\\/g, '/');
                if (!cleanId.endsWith('/vite/dist/client/client.mjs')) return null;
                return {
                  code: code
                    .replace(
                      /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                      'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
                    )
                    .replace(
                      'transport.connect(createHMRHandler(handleMessage));',
                      '/* HMR WebSocket disabled when DISABLE_HMR=true */'
                    ),
                  map: null,
                };
              },
            },
          ]
        : [],
    });

    app.use(async (req, res, next) => {
      if (req.method !== 'GET') return next();
      const reqPath = req.path;
      if (
        reqPath.startsWith('/api/') ||
        reqPath.startsWith('/@') ||
        reqPath.startsWith('/src/') ||
        reqPath.startsWith('/node_modules/') ||
        reqPath.startsWith('/assets/')
      ) {
        return next();
      }
      const ext = path.extname(reqPath);
      if (ext && ext !== '.html') {
        return next();
      }
      if (isKnownAppRoute(reqPath)) {
        return next();
      }
      try {
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const notFoundHtml = injectNotFoundSeoHtml(transformed);
        res.status(404);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(notFoundHtml);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath, { index: false }));
    app.get('*', async (req, res) => {
      const knownRoute = isKnownAppRoute(req.path);
      if (!knownRoute) {
        const ext = path.extname(req.path);
        if (ext && ext !== '.html') {
          res.status(404).type('text/plain').send('Not Found');
          return;
        }
      }
      try {
        const rawHtml = fs.readFileSync(indexHtmlPath, 'utf8');
        const html = knownRoute
          ? injectDynamicSeoHtml(rawHtml, await getServerSeoSettings(), req)
          : injectNotFoundSeoHtml(rawHtml);
        res.status(knownRoute ? 200 : 404);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(html);
      } catch {
        res.status(knownRoute ? 200 : 404).sendFile(indexHtmlPath);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gift Gallery server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Gift Gallery server:', err);
  process.exit(1);
});
