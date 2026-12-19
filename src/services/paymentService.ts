import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import { STORE_INFO } from '../data/storeConfig';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { PaymentSettings } from '../types/store';

export const PAYMENT_SETTINGS_DOC = 'settings/payment';
const PAYMENT_PROOFS_COLLECTION = 'paymentProofs';

export const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/;
export const IFSC_CODE_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const ACCOUNT_NUMBER_REGEX = /^[a-zA-Z0-9]{6,24}$/;
export const UTR_NUMBER_REGEX = /^[a-zA-Z0-9._-]{6,40}$/;
export const MAX_PROOF_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = {
  payeeName: STORE_INFO.storeName,
  upiId: STORE_INFO.payments.upi.id,
  secondaryUpiId: STORE_INFO.payments.upi.secondaryId,
  secondaryPayeeName: STORE_INFO.storeName,
  accountHolder: STORE_INFO.storeName,
  accountNumber: '',
  ifscCode: '',
  bankName: '',
  instructions:
    'Pay the exact order amount by UPI, then enter the UTR (transaction reference number) to complete your order. Delivery is free.',
  uploadedQrUrl: '',
  uploadedQrPath: '',
  enableUpi: true,
  enableBankTransfer: false,
  enableStripe: true,
};

function sanitizePlainText(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function validateUpiId(upiId: string): string | null {
  const trimmed = upiId.trim();
  if (!trimmed) return 'Primary UPI ID is required when UPI payment is enabled.';
  if (trimmed.length > 128) return 'Primary UPI ID must be 128 characters or fewer.';
  if (!UPI_ID_REGEX.test(trimmed)) {
    return 'Enter a valid UPI ID in the format name@bank (e.g., paytmqr6hd1yx@ptys).';
  }
  return null;
}

export function validateSecondaryUpiId(secondaryUpiId: string, primaryUpiId?: string): string | null {
  const trimmed = secondaryUpiId.trim();
  if (!trimmed) return null;
  if (trimmed.length > 128) return 'Secondary UPI ID must be 128 characters or fewer.';
  if (!UPI_ID_REGEX.test(trimmed)) {
    return 'Enter a valid secondary UPI ID in the format name@bank (e.g., paytmqr6hd1yx@ptys).';
  }
  if (!primaryUpiId?.trim()) {
    return 'Configure a valid Primary UPI ID before adding a Secondary UPI ID.';
  }
  if (trimmed.toLowerCase() === primaryUpiId.trim().toLowerCase()) {
    return 'Secondary UPI ID must be different from the Primary UPI ID.';
  }
  return null;
}

export function validateIfscCode(ifsc: string): string | null {
  const trimmed = ifsc.trim().toUpperCase();
  if (!trimmed) return 'IFSC code is required when Bank Transfer is enabled.';
  if (!IFSC_CODE_REGEX.test(trimmed)) {
    return 'Enter a valid 11-character IFSC code (e.g., HDFC0001234).';
  }
  return null;
}

export function validateUtrNumber(utr: string): string | null {
  const trimmed = utr.trim();
  if (!trimmed) {
    return 'Please enter your UTR / Transaction Reference ID.';
  }
  if (!UTR_NUMBER_REGEX.test(trimmed)) {
    return 'UTR / Transaction ID must be 6–40 characters (letters, numbers, ., _, -).';
  }
  if (/^(.)\1+$/.test(trimmed)) {
    return 'Please enter a genuine UTR / Transaction Reference ID (repeated characters are invalid).';
  }
  return null;
}

export interface PaymentSettingsValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  firstError?: string;
}

export function validatePaymentSettings(input: PaymentSettings): PaymentSettingsValidationResult {
  const errors: Record<string, string> = {};

  const payee = sanitizePlainText(input.payeeName, 120);
  if (payee.length < 2 || payee.length > 120) {
    errors.payeeName = 'Payee / business name must be between 2 and 120 characters.';
  }

  const upiTrimmed = (input.upiId || '').trim();
  if (input.enableUpi || upiTrimmed.length > 0) {
    const upiErr = validateUpiId(upiTrimmed);
    if (upiErr) errors.upiId = upiErr;
  }

  const secondaryUpiTrimmed = (input.secondaryUpiId || '').trim();
  if (secondaryUpiTrimmed.length > 0) {
    const secErr = validateSecondaryUpiId(secondaryUpiTrimmed, upiTrimmed);
    if (secErr) errors.secondaryUpiId = secErr;
  }

  const secondaryPayee = sanitizePlainText(input.secondaryPayeeName, 120);
  if (secondaryPayee.length > 0 && secondaryPayee.length < 2) {
    errors.secondaryPayeeName = 'Secondary payee name must be at least 2 characters if entered.';
  } else if (secondaryPayee.length > 120) {
    errors.secondaryPayeeName = 'Secondary payee name must be 120 characters or fewer.';
  }

  const hasAnyBankValue =
    Boolean(input.accountHolder?.trim()) ||
    Boolean(input.accountNumber?.trim()) ||
    Boolean(input.ifscCode?.trim()) ||
    Boolean(input.bankName?.trim());

  if (input.enableBankTransfer || hasAnyBankValue) {
    const holder = sanitizePlainText(input.accountHolder, 120);
    const accNo = (input.accountNumber || '').replace(/\s+/g, '').trim();
    const ifsc = (input.ifscCode || '').trim().toUpperCase();
    const bank = sanitizePlainText(input.bankName, 120);

    if (input.enableBankTransfer && holder.length < 2) {
      errors.accountHolder = 'Account holder name is required for Bank Transfer.';
    } else if (holder.length > 120) {
      errors.accountHolder = 'Account holder name must be 120 characters or fewer.';
    }

    if (input.enableBankTransfer && !accNo) {
      errors.accountNumber = 'Account number is required for Bank Transfer.';
    } else if (accNo && (!ACCOUNT_NUMBER_REGEX.test(accNo) || /^0+$/.test(accNo))) {
      errors.accountNumber = 'Account number must be 6–24 valid letters or digits.';
    }

    if (input.enableBankTransfer || ifsc) {
      const ifscErr = validateIfscCode(ifsc);
      if (ifscErr) errors.ifscCode = ifscErr;
    }

    if (input.enableBankTransfer && bank.length < 2) {
      errors.bankName = 'Bank name is required for Bank Transfer.';
    } else if (bank.length > 120) {
      errors.bankName = 'Bank name must be 120 characters or fewer.';
    }
  }

  if ((input.instructions || '').trim().length > 1000) {
    errors.instructions = 'Payment instructions must be 1,000 characters or fewer.';
  }

  if (!input.enableUpi && !input.enableBankTransfer && !input.enableStripe) {
    errors.methods = 'Enable at least one payment method so customers can complete checkout.';
  }

  const keys = Object.keys(errors);
  return {
    valid: keys.length === 0,
    errors,
    firstError: keys.length > 0 ? errors[keys[0]] : undefined,
  };
}

export function normalizePaymentSettings(
  raw?: Partial<PaymentSettings> | null
): PaymentSettings {
  return {
    payeeName:
      typeof raw?.payeeName === 'string'
        ? sanitizePlainText(raw.payeeName, 120)
        : DEFAULT_PAYMENT_SETTINGS.payeeName,
    upiId:
      typeof raw?.upiId === 'string'
        ? raw.upiId.replace(/\s+/g, '').slice(0, 128)
        : DEFAULT_PAYMENT_SETTINGS.upiId,
    secondaryUpiId:
      typeof raw?.secondaryUpiId === 'string'
        ? raw.secondaryUpiId.replace(/\s+/g, '').slice(0, 128)
        : DEFAULT_PAYMENT_SETTINGS.secondaryUpiId,
    secondaryPayeeName:
      typeof raw?.secondaryPayeeName === 'string'
        ? sanitizePlainText(raw.secondaryPayeeName, 120)
        : '',
    accountHolder: sanitizePlainText(raw?.accountHolder, 120),
    accountNumber: String(raw?.accountNumber ?? '')
      .replace(/\s+/g, '')
      .slice(0, 24),
    ifscCode: String(raw?.ifscCode ?? '')
      .replace(/\s+/g, '')
      .toUpperCase()
      .slice(0, 11),
    bankName: sanitizePlainText(raw?.bankName, 120),
    instructions:
      typeof raw?.instructions === 'string'
        ? raw.instructions.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, 1000)
        : DEFAULT_PAYMENT_SETTINGS.instructions,
    uploadedQrUrl: '',
    uploadedQrPath: '',
    enableUpi: typeof raw?.enableUpi === 'boolean' ? raw.enableUpi : DEFAULT_PAYMENT_SETTINGS.enableUpi,
    enableBankTransfer:
      typeof raw?.enableBankTransfer === 'boolean'
        ? raw.enableBankTransfer
        : DEFAULT_PAYMENT_SETTINGS.enableBankTransfer,
    enableStripe:
      typeof raw?.enableStripe === 'boolean' ? raw.enableStripe : DEFAULT_PAYMENT_SETTINGS.enableStripe,
    updatedAt: raw?.updatedAt,
    updatedBy: raw?.updatedBy,
  };
}

export function isBankTransferConfigured(settings: PaymentSettings): boolean {
  return Boolean(
    settings.enableBankTransfer &&
      sanitizePlainText(settings.accountHolder, 120).length >= 2 &&
      sanitizePlainText(settings.bankName, 120).length >= 2 &&
      ACCOUNT_NUMBER_REGEX.test(settings.accountNumber || '') &&
      !/^0+$/.test(settings.accountNumber || '') &&
      IFSC_CODE_REGEX.test((settings.ifscCode || '').toUpperCase())
  );
}

export async function getPaymentSettings(): Promise<PaymentSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'payment'));
    if (!snap.exists()) return DEFAULT_PAYMENT_SETTINGS;
    return normalizePaymentSettings(snap.data() as Partial<PaymentSettings>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, PAYMENT_SETTINGS_DOC);
  }
}

export function subscribePaymentSettings(
  onData: (settings: PaymentSettings) => void,
  onError?: (err: Error) => void
): () => void {
  return onSnapshot(
    doc(db, 'settings', 'payment'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_PAYMENT_SETTINGS);
        return;
      }
      onData(normalizePaymentSettings(snap.data() as Partial<PaymentSettings>));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, PAYMENT_SETTINGS_DOC);
      } catch (wrapped) {
        if (onError) onError(wrapped as Error);
      }
    }
  );
}

export async function savePaymentSettings(
  input: PaymentSettings,
  updatedByEmail?: string
): Promise<PaymentSettings> {
  const sanitized = normalizePaymentSettings(input);
  const validation = validatePaymentSettings(sanitized);
  if (!validation.valid) {
    throw new Error(validation.firstError || 'Invalid payment settings.');
  }

  const now = new Date().toISOString();
  const payload: PaymentSettings = {
    ...sanitized,
    instructions: sanitized.instructions.trim(),
    uploadedQrUrl: '',
    uploadedQrPath: '',
    updatedAt: now,
    updatedBy: sanitizePlainText(
      updatedByEmail || auth.currentUser?.email || auth.currentUser?.uid || 'admin',
      256
    ),
  };

  try {
    await setDoc(doc(db, 'settings', 'payment'), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, PAYMENT_SETTINGS_DOC);
  }
}


function compressProofToDataUrl(
  file: File,
  options: { maxDim: number; maxDataUrlLength: number }
): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Failed to read image "${file.name}".`));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(`Unsupported or corrupted image file "${file.name}".`));
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > options.maxDim || height > options.maxDim) {
          if (width >= height) {
            height = Math.round((height * options.maxDim) / width);
            width = options.maxDim;
          } else {
            width = Math.round((width * options.maxDim) / height);
            height = options.maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.88;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > options.maxDataUrlLength && quality > 0.35) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > options.maxDataUrlLength) {
          reject(new Error(`Image "${file.name}" is too large even after compression.`));
        } else {
          resolve({ dataUrl, mimeType: 'image/jpeg' });
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadPaymentScreenshot(
  file: File,
  onProgress?: (pct: number) => void
): Promise<{ url: string; proofId?: string }> {
  if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
    throw new Error('Payment screenshot must be PNG, JPG, or WebP.');
  }
  if (file.size > MAX_PROOF_SIZE_BYTES) {
    throw new Error('Payment screenshot must be 5 MB or smaller.');
  }

  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Please sign in before uploading a payment screenshot.');
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
  if (onProgress) onProgress(35);

  const { dataUrl, mimeType } = await compressProofToDataUrl(file, {
    maxDim: 1100,
    maxDataUrlLength: 600000,
  });
  if (onProgress) onProgress(75);

  const proofId = `proof_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const proofPath = `${PAYMENT_PROOFS_COLLECTION}/${proofId}`;
  try {
    await setDoc(doc(db, PAYMENT_PROOFS_COLLECTION, proofId), {
      id: proofId,
      dataUrl,
      mimeType,
      fileName: safeName,
      uploadedBy: uid,
      createdAt: new Date().toISOString(),
    });
    if (onProgress) onProgress(100);
    return { url: `proof:${proofId}`, proofId };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, proofPath);
  }
}

export async function resolvePaymentScreenshotUrl(urlOrProofRef?: string): Promise<string | null> {
  if (!urlOrProofRef) return null;
  if (!urlOrProofRef.startsWith('proof:')) {
    if (urlOrProofRef.startsWith('https://firebasestorage.googleapis.com/')) {
      return urlOrProofRef;
    }
    return null;
  }

  const proofId = urlOrProofRef.slice('proof:'.length).trim();
  if (!/^proof_[0-9]+_[a-z0-9]+$/.test(proofId)) return null;

  const path = `${PAYMENT_PROOFS_COLLECTION}/${proofId}`;
  try {
    const snap = await getDoc(doc(db, PAYMENT_PROOFS_COLLECTION, proofId));
    if (!snap.exists()) return null;
    const data = snap.data() as { dataUrl?: string };
    if (
      typeof data.dataUrl === 'string' &&
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data.dataUrl)
    ) {
      return data.dataUrl;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export function buildUpiDeepLink({
  upiId,
  payeeName,
  amount,
  note,
}: {
  upiId: string;
  payeeName?: string;
  amount: number;
  note?: string;
}): string {
  const rawUpi = (upiId || '').trim();
  const safeUpi = UPI_ID_REGEX.test(rawUpi) ? rawUpi : STORE_INFO.payments.upi.id;
  const cleanName = sanitizePlainText(payeeName || STORE_INFO.storeName, 60) || STORE_INFO.storeName;
  const numericAmount = Number(amount);
  const cleanAmount = Number.isFinite(numericAmount) ? Math.max(0, numericAmount).toFixed(2) : '0.00';
  const cleanNote = sanitizePlainText(note || '', 50);
  const base = `upi://pay?pa=${safeUpi}&pn=${encodeURIComponent(
    cleanName
  )}&am=${cleanAmount}&cu=INR`;
  return cleanNote ? `${base}&tn=${encodeURIComponent(cleanNote)}` : base;
}

export interface UpiAppLinks {
  gpay: string;
  phonepe: string;
  paytm: string;
  generic: string;
}

export function buildUpiAppLinks(params: {
  upiId: string;
  payeeName?: string;
  amount: number;
  note?: string;
}): UpiAppLinks {
  const generic = buildUpiDeepLink(params);
  const query = generic.slice('upi://pay'.length);
  return {
    gpay: `tez://upi/pay${query}`,
    phonepe: `phonepe://pay${query}`,
    paytm: `paytmmp://pay${query}`,
    generic,
  };
}

export async function copyToClipboardSafely(value: string): Promise<boolean> {
  if (!value) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback for embedded iframe contexts
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return Boolean(ok);
  } catch {
    return false;
  }
}
