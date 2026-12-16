import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const SHIPPING_CONFIG = {
  FREE_THRESHOLD_INR: 0,
  STANDARD_FEE_INR: 0,
} as const;

export function calculateShippingCharge(_itemsSubtotal: number): number {
  return 0;
}

export function formatINR(amount: number): string {
  const safeAmount = Number(amount) || 0;
  const hasFraction = Math.abs(safeAmount - Math.round(safeAmount)) > 0.001;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(safeAmount);
}

export function normalizeAssetPath(path?: string): string {
  if (!path || typeof path !== 'string') return '';
  const trimmed = path.trim();
  return trimmed.startsWith('/src/assets/images/')
    ? trimmed.replace('/src/assets/images/', '/assets/images/')
    : trimmed;
}

const SEEDED_MOCK_IDS = new Set([
  '1', '2', '3', '4', '5', '6', '7', '8', '9',
  '10', '11', '12', '13', '14', '15', '16', '17', '18',
]);

export function isSeededMockProduct(product: { id: string; image?: string }): boolean {
  return (
    SEEDED_MOCK_IDS.has(product.id) &&
    typeof product.image === 'string' &&
    (product.image.startsWith('/src/assets/images/') || product.image.startsWith('/assets/images/'))
  );
}

export function extractErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || 'Unknown error');
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : undefined;
  try {
    const parsed = JSON.parse(msg);
    if (parsed && typeof parsed === 'object' && 'error' in parsed) {
      const prefix = parsed.code ? `[${parsed.code}] ` : '';
      const verifyNote =
        parsed.authInfo?.emailVerified === false &&
        String(parsed.error || '').toLowerCase().includes('permission')
          ? ' Your email is not verified — sign in with Google or verify your email so Firestore allows admin writes.'
          : '';
      return `${prefix}${parsed.error}${
        parsed.path ? ` (${parsed.operationType || 'write'} on ${parsed.path})` : ''
      }.${verifyNote}`;
    }
  } catch {
    // Plain string error
  }
  return code ? `[${code}] ${msg}` : msg;
}

export function normalizeSku(sku: string): string {
  return sku.trim().toUpperCase().replace(/\s+/g, '-');
}

export function getDiscountPercent(price: number, oldPrice?: number): number {
  const p = Number(price) || 0;
  const op = Number(oldPrice) || 0;
  if (op <= 0 || p <= 0 || op <= p) return 0;
  const pct = Math.round(((op - p) / op) * 100);
  return Math.max(0, Math.min(99, pct));
}

export function getProductImages(product: {
  image?: string;
  images?: string[];
  additionalImages?: string[];
}): string[] {
  const combined = [
    ...(product.image ? [product.image] : []),
    ...(Array.isArray(product.images) ? product.images : []),
    ...(Array.isArray(product.additionalImages) ? product.additionalImages : []),
  ]
    .map((img) => (typeof img === 'string' ? normalizeAssetPath(img.trim()) : ''))
    .filter(Boolean);
  return Array.from(new Set(combined)).slice(0, 10);
}
