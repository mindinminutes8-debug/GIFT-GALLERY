import { useEffect, useState } from 'react';
import { doc, getDoc, onSnapshot, setDoc, Unsubscribe } from 'firebase/firestore';
import { auth, db, handleFirestoreError, isVerifiedAdminUser, OperationType } from '../lib/firebase';
import { ShippingSettings } from '../types/store';
import {
  DEFAULT_SHIPPING_SETTINGS,
  getSavedDeliveryPincode,
  PINCODE_CHANGE_EVENT,
  sanitizeShippingSettings,
  saveDeliveryPincode,
} from '../utils/shipping';

export const SHIPPING_SETTINGS_DOC_PATH = 'settings/shipping';

export interface ShippingValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  firstError?: string;
}

export function validateShippingSettings(
  input: Partial<ShippingSettings>
): ShippingValidationResult {
  const errors: Record<string, string> = {};

  const checkNum = (
    key: keyof ShippingSettings,
    label: string,
    max: number
  ) => {
    const raw = input[key];
    const num = Number(raw);
    if (raw === undefined || raw === null || String(raw).trim() === '' || !Number.isFinite(num)) {
      errors[key] = `${label} must be a valid number.`;
      return;
    }
    if (num < 0 || num > max) {
      errors[key] = `${label} must be between ₹0 and ₹${max.toLocaleString('en-IN')}.`;
    }
  };

  checkNum('freeShippingThreshold', 'Free delivery threshold', 100000);
  checkNum('flatShippingFee', 'Flat delivery charge', 5000);
  checkNum('zone1Fee', 'Mumbai & MMR local charge', 5000);
  checkNum('zone2Fee', 'Maharashtra & metro charge', 5000);
  checkNum('zone3Fee', 'Rest of India charge', 5000);

  if (String(input.zone1Timeline || '').trim().length > 80) {
    errors.zone1Timeline = 'Timeline must be 80 characters or fewer.';
  }
  if (String(input.zone2Timeline || '').trim().length > 80) {
    errors.zone2Timeline = 'Timeline must be 80 characters or fewer.';
  }
  if (String(input.zone3Timeline || '').trim().length > 80) {
    errors.zone3Timeline = 'Timeline must be 80 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    firstError: Object.values(errors)[0],
  };
}

export async function getShippingSettings(): Promise<ShippingSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'shipping'));
    if (snap.exists()) {
      return sanitizeShippingSettings(snap.data() as Partial<ShippingSettings>);
    }
    return { ...DEFAULT_SHIPPING_SETTINGS };
  } catch (error) {
    console.warn('Could not fetch shipping settings, falling back to defaults:', error);
    return { ...DEFAULT_SHIPPING_SETTINGS };
  }
}

export function subscribeShippingSettings(
  onChange: (settings: ShippingSettings) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'settings', 'shipping'),
    (snap) => {
      if (snap.exists()) {
        onChange(sanitizeShippingSettings(snap.data() as Partial<ShippingSettings>));
      } else {
        onChange({ ...DEFAULT_SHIPPING_SETTINGS });
      }
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveShippingSettings(
  input: ShippingSettings
): Promise<ShippingSettings> {
  const currentUser = auth.currentUser;
  if (!currentUser || !isVerifiedAdminUser(currentUser)) {
    throw new Error('Only authorized administrators with verified email can save shipping settings.');
  }

  const validation = validateShippingSettings(input);
  if (!validation.valid) {
    throw new Error(validation.firstError || 'Please fix invalid shipping configuration fields.');
  }

  const sanitized = sanitizeShippingSettings(input);
  const payload: ShippingSettings = {
    pricingMode: sanitized.pricingMode,
    freeShippingThreshold: sanitized.freeShippingThreshold,
    flatShippingFee: sanitized.flatShippingFee,
    zone1Fee: sanitized.zone1Fee,
    zone2Fee: sanitized.zone2Fee,
    zone3Fee: sanitized.zone3Fee,
    zone1Timeline: sanitized.zone1Timeline,
    zone2Timeline: sanitized.zone2Timeline,
    zone3Timeline: sanitized.zone3Timeline,
    updatedAt: new Date().toISOString(),
    updatedBy: currentUser.email || currentUser.uid,
  };

  try {
    await setDoc(doc(db, 'settings', 'shipping'), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, SHIPPING_SETTINGS_DOC_PATH);
  }
}

export function useShippingConfig() {
  const [settings, setSettings] = useState<ShippingSettings>(DEFAULT_SHIPPING_SETTINGS);
  const [pincode, setPincodeState] = useState<string>(() => getSavedDeliveryPincode());

  useEffect(() => {
    const unsub = subscribeShippingSettings(
      (next) => setSettings(next),
      () => {
        // Keep defaults on transient network error
      }
    );

    const onPinChange = () => {
      setPincodeState(getSavedDeliveryPincode());
    };
    window.addEventListener(PINCODE_CHANGE_EVENT, onPinChange);
    window.addEventListener('storage', onPinChange);

    return () => {
      unsub();
      window.removeEventListener(PINCODE_CHANGE_EVENT, onPinChange);
      window.removeEventListener('storage', onPinChange);
    };
  }, []);

  const updatePincode = (nextPin: string) => {
    const clean = saveDeliveryPincode(nextPin);
    setPincodeState(clean);
    return clean;
  };

  return { settings, pincode, updatePincode };
}
