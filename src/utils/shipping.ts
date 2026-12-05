import type { ShippingSettings, ShippingZone } from '../types/store.ts';

export const DELIVERY_PINCODE_STORAGE_KEY = 'gift-gallery-delivery-pincode';
export const PINCODE_CHANGE_EVENT = 'gg-delivery-pincode-change';
export const INDIAN_PINCODE_REGEX = /^[1-8][0-9]{5}$/;

export const DEFAULT_SHIPPING_SETTINGS: ShippingSettings = {
  pricingMode: 'flat',
  freeShippingThreshold: 0,
  flatShippingFee: 0,
  zone1Fee: 0,
  zone2Fee: 0,
  zone3Fee: 0,
  zone1Timeline: '1–2 Business Days',
  zone2Timeline: '2–4 Business Days',
  zone3Timeline: '3–6 Business Days',
};

const METRO_ZONE2_PREFIXES = new Set([
  '110', // New Delhi
  '121', // Faridabad
  '122', // Gurgaon
  '160', // Chandigarh
  '201', // Noida / Ghaziabad
  '302', // Jaipur
  '380', // Ahmedabad
  '382', // Gandhinagar
  '390', // Vadodara
  '395', // Surat
  '396', // Vapi / Valsad
  '452', // Indore
  '500', // Hyderabad
  '560', // Bengaluru
  '600', // Chennai
  '700', // Kolkata
]);

export function cleanPincode(value?: string | null): string {
  return String(value ?? '')
    .replace(/\D/g, '')
    .slice(0, 6);
}

export function isValidIndianPincode(pincode?: string | null): boolean {
  return INDIAN_PINCODE_REGEX.test(cleanPincode(pincode));
}

export interface PincodeZoneInfo {
  zone: ShippingZone;
  label: string;
  shortLabel: string;
}

export function classifyIndianPincode(pincode: string): PincodeZoneInfo | null {
  const clean = cleanPincode(pincode);
  if (!INDIAN_PINCODE_REGEX.test(clean)) return null;

  const prefix3 = clean.slice(0, 3);
  const prefix4 = clean.slice(0, 4);
  const num3 = Number(prefix3);

  // Zone 1: Mumbai & MMR Local (Mumbai, Thane MMR, Mira-Bhayandar, Kalyan-Dombivli, Navi Mumbai)
  if (
    prefix3 === '400' ||
    prefix3 === '401' ||
    prefix3 === '421' ||
    prefix4 === '4102'
  ) {
    return {
      zone: 'zone_1',
      label: 'Mumbai & MMR Local',
      shortLabel: 'Mumbai Local',
    };
  }

  // Zone 2: Rest of Maharashtra, Goa & Major Metro Cities
  if ((num3 >= 402 && num3 <= 445) || METRO_ZONE2_PREFIXES.has(prefix3)) {
    return {
      zone: 'zone_2',
      label: 'Maharashtra & Metro Cities',
      shortLabel: 'Metro / MH',
    };
  }

  // Zone 3: Rest of India
  return {
    zone: 'zone_3',
    label: 'Rest of India',
    shortLabel: 'Rest of India',
  };
}

function cleanTimeline(val: unknown, fallback: string): string {
  const cleaned = String(val ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}

export function sanitizeShippingSettings(
  input?: Partial<ShippingSettings> | Record<string, unknown> | null
): ShippingSettings {
  const raw = input || {};

  return {
    pricingMode: 'flat',
    freeShippingThreshold: 0,
    flatShippingFee: 0,
    zone1Fee: 0,
    zone2Fee: 0,
    zone3Fee: 0,
    zone1Timeline: cleanTimeline(raw.zone1Timeline, DEFAULT_SHIPPING_SETTINGS.zone1Timeline),
    zone2Timeline: cleanTimeline(raw.zone2Timeline, DEFAULT_SHIPPING_SETTINGS.zone2Timeline),
    zone3Timeline: cleanTimeline(raw.zone3Timeline, DEFAULT_SHIPPING_SETTINGS.zone3Timeline),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

export interface ShippingQuote {
  shippingCost: number;
  hasExactCharge: boolean;
  isFreeUnlocked: boolean;
  zone?: ShippingZone;
  zoneLabel: string;
  timeline: string;
  freeThreshold: number;
  remainingForFree: number;
  minPossibleFee: number;
  maxPossibleFee: number;
  pincode: string;
}

export function resolveShippingQuote(
  _itemsSubtotal: number,
  rawSettings?: Partial<ShippingSettings> | null,
  pincode?: string | null
): ShippingQuote {
  const settings = sanitizeShippingSettings(rawSettings);
  const cleanedPin = cleanPincode(pincode);
  const zoneInfo = classifyIndianPincode(cleanedPin);

  const zoneTimeline =
    zoneInfo?.zone === 'zone_1'
      ? settings.zone1Timeline
      : zoneInfo?.zone === 'zone_3'
        ? settings.zone3Timeline
        : settings.zone2Timeline;

  return {
    shippingCost: 0,
    hasExactCharge: true,
    isFreeUnlocked: true,
    zone: zoneInfo?.zone,
    zoneLabel: zoneInfo ? `${zoneInfo.label} (Free)` : 'Free Delivery on All Orders',
    timeline: zoneTimeline,
    freeThreshold: 0,
    remainingForFree: 0,
    minPossibleFee: 0,
    maxPossibleFee: 0,
    pincode: zoneInfo ? cleanedPin : '',
  };
}

export function getSavedDeliveryPincode(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(DELIVERY_PINCODE_STORAGE_KEY) || '';
    return isValidIndianPincode(saved) ? cleanPincode(saved) : '';
  } catch {
    return '';
  }
}

export function saveDeliveryPincode(pincode: string): string {
  const clean = cleanPincode(pincode);
  if (typeof window === 'undefined') return clean;
  try {
    if (isValidIndianPincode(clean)) {
      window.localStorage.setItem(DELIVERY_PINCODE_STORAGE_KEY, clean);
    } else if (!clean) {
      window.localStorage.removeItem(DELIVERY_PINCODE_STORAGE_KEY);
    }
    window.dispatchEvent(new CustomEvent(PINCODE_CHANGE_EVENT, { detail: clean }));
  } catch {
    // Ignore storage errors
  }
  return clean;
}
