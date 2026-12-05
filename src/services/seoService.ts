import { doc, getDoc, onSnapshot, setDoc, Unsubscribe } from 'firebase/firestore';
import { auth, db, isVerifiedAdminUser } from '../lib/firebase';
import { SeoSettings } from '../types/store';

export const SEO_SETTINGS_DOC_PATH = 'settings/seo';

export const DEFAULT_SEO_SETTINGS: SeoSettings = {
  siteName: 'Gift Gallery',
  siteTitle: 'Gift Gallery – Best Gift Store in Andheri East, Mumbai | Personalized & Luxury Gifts',
  metaDescription:
    'Visit Gift Gallery in Marol, Andheri East, Mumbai for the finest personalized gifts, luxury hampers, festival hampers, and birthday treasures. Free gift wrapping above ₹1,999 & express delivery across India!',
  keywords:
    'Gift Gallery, gift shop in Andheri East Mumbai, luxury gift hampers Mumbai, personalized gifts Marol, anniversary gifts Mumbai, birthday gifts India',
  ogTitle: 'Gift Gallery – Exquisite Luxury Gifts | Andheri East, Mumbai',
  ogDescription:
    'Curating unforgettable gifts, artisanal hampers, and personalized keepsakes in Andheri East, Mumbai with express delivery across India.',
  ogImage: '/assets/images/luxury_wrapped_gifts_1794082410574.jpg',
  twitterCard: 'summary_large_image',
  canonicalBaseUrl: '',
  robots: 'index, follow',
};

function cleanSingleLine(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function isValidSeoImageUrl(value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  if (v.length > 2048) return false;
  return /^(\/assets\/|\/api\/media\/|https?:\/\/)/i.test(v);
}

export function isValidCanonicalBaseUrl(value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  if (v.length > 300 || !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(v)) return false;
  try {
    const parsed = new URL(v);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sanitizeSeoSettings(
  input: Partial<SeoSettings> | Record<string, unknown> | undefined
): SeoSettings {
  const raw = input || {};
  const twitterCard = raw.twitterCard === 'summary' ? 'summary' : 'summary_large_image';
  const robots = raw.robots === 'noindex, nofollow' ? 'noindex, nofollow' : 'index, follow';

  const siteName = cleanSingleLine(raw.siteName ?? DEFAULT_SEO_SETTINGS.siteName, 80);
  const siteTitle = cleanSingleLine(raw.siteTitle ?? DEFAULT_SEO_SETTINGS.siteTitle, 140);
  const metaDescription = cleanSingleLine(
    raw.metaDescription ?? DEFAULT_SEO_SETTINGS.metaDescription,
    320
  );
  const keywords = cleanSingleLine(raw.keywords ?? DEFAULT_SEO_SETTINGS.keywords, 500);
  const ogTitle = cleanSingleLine(raw.ogTitle ?? '', 140);
  const ogDescription = cleanSingleLine(raw.ogDescription ?? '', 320);
  const rawOgImage = cleanSingleLine(raw.ogImage ?? DEFAULT_SEO_SETTINGS.ogImage, 2048);
  const ogImage = isValidSeoImageUrl(rawOgImage) ? rawOgImage : DEFAULT_SEO_SETTINGS.ogImage;
  const rawCanonical = cleanSingleLine(raw.canonicalBaseUrl ?? '', 300).replace(/\/+$/, '');
  const canonicalBaseUrl = isValidCanonicalBaseUrl(rawCanonical) ? rawCanonical : '';

  return {
    siteName: siteName || DEFAULT_SEO_SETTINGS.siteName,
    siteTitle: siteTitle || DEFAULT_SEO_SETTINGS.siteTitle,
    metaDescription: metaDescription || DEFAULT_SEO_SETTINGS.metaDescription,
    keywords,
    ogTitle,
    ogDescription,
    ogImage,
    twitterCard,
    canonicalBaseUrl,
    robots,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

export interface SeoValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  firstError?: string;
}

export function validateSeoSettings(input: Partial<SeoSettings>): SeoValidationResult {
  const errors: Record<string, string> = {};
  const siteName = cleanSingleLine(input.siteName, 80);
  const siteTitle = cleanSingleLine(input.siteTitle, 140);
  const metaDescription = cleanSingleLine(input.metaDescription, 320);
  const ogImage = cleanSingleLine(input.ogImage, 2048);
  const canonicalBaseUrl = cleanSingleLine(input.canonicalBaseUrl, 300);

  if (siteName.length < 2) {
    errors.siteName = 'Brand / site name must be at least 2 characters.';
  }
  if (siteTitle.length < 10) {
    errors.siteTitle = 'Global site title must be at least 10 characters.';
  }
  if (metaDescription.length < 30) {
    errors.metaDescription = 'Meta description should be at least 30 characters for search clarity.';
  }
  if (ogImage && !isValidSeoImageUrl(ogImage)) {
    errors.ogImage = 'Social image must be an https:// URL or a /assets/ or /api/media/ path.';
  }
  if (canonicalBaseUrl && !isValidCanonicalBaseUrl(canonicalBaseUrl)) {
    errors.canonicalBaseUrl = 'Canonical base URL must start with https:// or http://.';
  }

  const firstError = Object.values(errors)[0];
  return {
    valid: Object.keys(errors).length === 0,
    errors,
    firstError,
  };
}

export async function getSeoSettings(): Promise<SeoSettings> {
  const snap = await getDoc(doc(db, 'settings', 'seo'));
  if (snap.exists()) {
    return sanitizeSeoSettings(snap.data() as Partial<SeoSettings>);
  }
  return { ...DEFAULT_SEO_SETTINGS };
}

export function subscribeSeoSettings(
  onChange: (settings: SeoSettings) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'settings', 'seo'),
    (snap) => {
      if (snap.exists()) {
        onChange(sanitizeSeoSettings(snap.data() as Partial<SeoSettings>));
      } else {
        onChange({ ...DEFAULT_SEO_SETTINGS });
      }
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveSeoSettings(
  input: SeoSettings,
  updatedByEmail?: string
): Promise<SeoSettings> {
  if (!isVerifiedAdminUser(auth.currentUser)) {
    throw new Error('Only authorized administrators with a verified email can update SEO settings.');
  }

  const validation = validateSeoSettings(input);
  if (!validation.valid) {
    throw new Error(validation.firstError || 'Please fix the highlighted SEO fields.');
  }

  const normalized = sanitizeSeoSettings(input);
  const payload: SeoSettings = {
    siteName: normalized.siteName,
    siteTitle: normalized.siteTitle,
    metaDescription: normalized.metaDescription,
    keywords: normalized.keywords,
    ogTitle: normalized.ogTitle,
    ogDescription: normalized.ogDescription,
    ogImage: normalized.ogImage,
    twitterCard: normalized.twitterCard,
    canonicalBaseUrl: normalized.canonicalBaseUrl,
    robots: normalized.robots,
    updatedAt: new Date().toISOString(),
    updatedBy: cleanSingleLine(
      updatedByEmail || auth.currentUser?.email || auth.currentUser?.uid || 'admin',
      256
    ),
  };

  await setDoc(doc(db, 'settings', 'seo'), payload);
  return payload;
}

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  const selector = `meta[${attr}="${key}"]`;
  let tag = document.head.querySelector<HTMLMetaElement>(selector);
  if (!content) {
    if (tag) tag.remove();
    return;
  }
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function upsertCanonicalLink(href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!href) {
    if (link) link.remove();
    return;
  }
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function applySeoToDocument(seo: SeoSettings, pathname?: string): void {
  if (typeof document === 'undefined') return;

  const effectiveTitle = seo.siteTitle || DEFAULT_SEO_SETTINGS.siteTitle;
  const effectiveDescription = seo.metaDescription || DEFAULT_SEO_SETTINGS.metaDescription;
  const effectiveOgTitle = seo.ogTitle || effectiveTitle;
  const effectiveOgDescription = seo.ogDescription || effectiveDescription;
  const currentPath =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const origin =
    seo.canonicalBaseUrl ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const resolvedUrl = origin ? `${origin.replace(/\/+$/, '')}${currentPath}` : '';
  const resolvedImage =
    seo.ogImage && seo.ogImage.startsWith('/') && origin
      ? `${origin.replace(/\/+$/, '')}${seo.ogImage}`
      : seo.ogImage;

  document.title = effectiveTitle;

  upsertMetaTag('name', 'description', effectiveDescription);
  upsertMetaTag('name', 'keywords', seo.keywords);
  upsertMetaTag('name', 'robots', seo.robots);

  upsertMetaTag('property', 'og:type', 'website');
  upsertMetaTag('property', 'og:site_name', seo.siteName);
  upsertMetaTag('property', 'og:title', effectiveOgTitle);
  upsertMetaTag('property', 'og:description', effectiveOgDescription);
  upsertMetaTag('property', 'og:image', resolvedImage);
  if (resolvedUrl) {
    upsertMetaTag('property', 'og:url', resolvedUrl);
    upsertCanonicalLink(resolvedUrl);
  }

  upsertMetaTag('name', 'twitter:card', seo.twitterCard);
  upsertMetaTag('name', 'twitter:title', effectiveOgTitle);
  upsertMetaTag('name', 'twitter:description', effectiveOgDescription);
  upsertMetaTag('name', 'twitter:image', resolvedImage);

  // Sync JSON-LD LocalBusiness schema
  const ldScript = document.head.querySelector<HTMLScriptElement>(
    'script[type="application/ld+json"]'
  );
  if (ldScript && ldScript.textContent) {
    try {
      const jsonLd = JSON.parse(ldScript.textContent);
      jsonLd.name = seo.siteName || DEFAULT_SEO_SETTINGS.siteName;
      jsonLd.description = effectiveDescription;
      if (resolvedImage) jsonLd.image = resolvedImage;
      if (origin) jsonLd.url = origin;
      ldScript.textContent = JSON.stringify(jsonLd, null, 2);
    } catch {
      // Leave static JSON-LD intact if malformed
    }
  }
}
