import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Banknote,
  CheckCircle2,
  Copy,
  Download,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  Truck,
} from 'lucide-react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { useToast } from '../../contexts/ToastContext';
import { STORE_INFO } from '../../data/storeConfig';
import {
  buildUpiDeepLink,
  copyToClipboardSafely,
  validateSecondaryUpiId,
  validateUpiId,
} from '../../services/paymentService';
import {
  fetchStorePaymentSettings,
  StorePaymentSettingsRow,
  updateAdminPaymentSettings,
} from '../../services/supabaseApiService';
import { extractErrorMessage } from '../../utils/formatters';

interface SupabasePaymentFormState {
  payeeName: string;
  primaryUpiId: string;
  secondaryUpiId: string;
  secondaryPayeeName: string;
  qrImageUrl: string;
  instructions: string;
  enableUpi: boolean;
  enableCod: boolean;
  updatedAt?: string;
}

const DEFAULT_FORM_STATE: SupabasePaymentFormState = {
  payeeName: STORE_INFO.storeName,
  primaryUpiId: '',
  secondaryUpiId: '',
  secondaryPayeeName: '',
  qrImageUrl: '',
  instructions: '',
  enableUpi: false,
  enableCod: true,
};

function mapRowToForm(row: StorePaymentSettingsRow): SupabasePaymentFormState {
  return {
    payeeName: String(row.payee_name || STORE_INFO.storeName).trim() || STORE_INFO.storeName,
    primaryUpiId: String(row.primary_upi_id || '').trim(),
    secondaryUpiId: String(row.secondary_upi_id || '').trim(),
    secondaryPayeeName: String(row.secondary_payee_name || '').trim(),
    qrImageUrl: String(row.qr_image_url || '').trim(),
    instructions: String(row.instructions || ''),
    enableUpi: Boolean(row.enable_upi),
    enableCod: row.enable_cod !== false,
    updatedAt: row.updated_at,
  };
}

function areSettingsEqual(a: SupabasePaymentFormState, b: SupabasePaymentFormState): boolean {
  return (
    a.payeeName === b.payeeName &&
    a.primaryUpiId === b.primaryUpiId &&
    a.secondaryUpiId === b.secondaryUpiId &&
    a.secondaryPayeeName === b.secondaryPayeeName &&
    a.qrImageUrl === b.qrImageUrl &&
    a.instructions === b.instructions &&
    a.enableUpi === b.enableUpi &&
    a.enableCod === b.enableCod
  );
}

function isSafeQrUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.length > 2048) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const PaymentSettingsPanel: React.FC = () => {
  const { showToast } = useToast();

  const [form, setForm] = useState<SupabasePaymentFormState>(DEFAULT_FORM_STATE);
  const [savedBaseline, setSavedBaseline] = useState<SupabasePaymentFormState>(DEFAULT_FORM_STATE);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const testQrCanvasWrapRef = useRef<HTMLDivElement>(null);

  const isDirty = useMemo(() => !areSettingsEqual(form, savedBaseline), [form, savedBaseline]);

  const loadSettings = useCallback(async (showSuccessToast = false) => {
    setLoading(true);
    setLoadError(null);
    try {
      const row = await fetchStorePaymentSettings();
      const mapped = mapRowToForm(row);
      setSavedBaseline(mapped);
      setForm(mapped);
      setErrors({});
      if (showSuccessToast) {
        showToast('Reloaded latest payment settings from Supabase.');
      }
    } catch (err) {
      const msg = extractErrorMessage(err) || 'Failed to load store payment settings.';
      setLoadError(msg);
      if (showSuccessToast) showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadSettings(false);
  }, [loadSettings]);

  const clearFieldError = (field: string) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const copy = { ...prev };
      delete copy[field];
      return copy;
    });
  };

  const validateForm = (candidate: SupabasePaymentFormState): Record<string, string> => {
    const nextErrors: Record<string, string> = {};
    const payee = candidate.payeeName.trim();
    if (payee.length < 2 || payee.length > 120) {
      nextErrors.payeeName = 'Payee / business name must be between 2 and 120 characters.';
    }
    if (!candidate.enableUpi && !candidate.enableCod) {
      nextErrors.methods = 'Enable at least one payment method (COD or UPI).';
    }
    const primaryUpi = candidate.primaryUpiId.trim();
    if (candidate.enableUpi || primaryUpi.length > 0) {
      const err = validateUpiId(primaryUpi);
      if (err) nextErrors.primaryUpiId = err;
    }
    const secondaryUpi = candidate.secondaryUpiId.trim();
    if (secondaryUpi.length > 0) {
      const err = validateSecondaryUpiId(secondaryUpi, primaryUpi);
      if (err) nextErrors.secondaryUpiId = err;
    }
    const secPayee = candidate.secondaryPayeeName.trim();
    if (secPayee.length > 0 && secPayee.length < 2) {
      nextErrors.secondaryPayeeName = 'Secondary payee name must be at least 2 characters if entered.';
    } else if (secPayee.length > 120) {
      nextErrors.secondaryPayeeName = 'Secondary payee name must be 120 characters or fewer.';
    }
    if (candidate.qrImageUrl.trim() && !isSafeQrUrl(candidate.qrImageUrl)) {
      nextErrors.qrImageUrl = 'QR image URL must be a valid https://, http://, or / relative path.';
    }
    if (candidate.instructions.trim().length > 1000) {
      nextErrors.instructions = 'Payment instructions must be 1,000 characters or fewer.';
    }
    return nextErrors;
  };

  const handleDiscardChanges = () => {
    setForm(savedBaseline);
    setErrors({});
    showToast('Discarded unsaved edits.');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const validationErrors = validateForm(form);
    const errorKeys = Object.keys(validationErrors);
    if (errorKeys.length > 0) {
      setErrors(validationErrors);
      showToast(validationErrors[errorKeys[0]], 'error');
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const updated = await updateAdminPaymentSettings({
        payeeName: form.payeeName.trim(),
        primaryUpiId: form.primaryUpiId.trim(),
        secondaryUpiId: form.secondaryUpiId.trim(),
        secondaryPayeeName: form.secondaryPayeeName.trim(),
        qrImageUrl: form.qrImageUrl.trim(),
        instructions: form.instructions.trim(),
        enableUpi: form.enableUpi,
        enableCod: form.enableCod,
      });
      const mapped = mapRowToForm(updated);
      setSavedBaseline(mapped);
      setForm(mapped);
      showToast('Payment settings saved & live on checkout!');
    } catch (err) {
      const msg = extractErrorMessage(err);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const upiValidationError = validateUpiId(form.primaryUpiId || '');
  const hasValidPrimaryUpi = !upiValidationError;

  const secondaryUpiValidationError = form.secondaryUpiId.trim()
    ? validateSecondaryUpiId(form.secondaryUpiId, form.primaryUpiId)
    : null;
  const hasValidSecondaryUpi = Boolean(
    form.secondaryUpiId.trim() && !secondaryUpiValidationError
  );

  const testQrLink = hasValidPrimaryUpi
    ? buildUpiDeepLink({
        upiId: form.primaryUpiId,
        payeeName: form.payeeName || DEFAULT_FORM_STATE.payeeName,
        amount: 1,
        note: 'Order TEST-1',
      })
    : '';

  const alternateTestQrLink = hasValidSecondaryUpi
    ? buildUpiDeepLink({
        upiId: form.secondaryUpiId,
        payeeName: form.secondaryPayeeName.trim() || 'Gift Gallery',
        amount: 1,
        note: 'Order TEST-1',
      })
    : '';

  const handleCopyValue = async (value: string, label: string) => {
    const ok = await copyToClipboardSafely(value);
    if (ok) {
      showToast(`${label} copied`);
    } else {
      showToast(`Unable to copy automatically — please copy ${label} manually.`, 'error');
    }
  };

  const handleDownloadTestQr = () => {
    if (upiValidationError) {
      setErrors((prev) => ({ ...prev, primaryUpiId: upiValidationError }));
      showToast(upiValidationError, 'error');
      return;
    }

    const canvas = testQrCanvasWrapRef.current?.querySelector('canvas');
    if (!canvas) {
      showToast('Could not generate test QR image. Please try again.', 'error');
      return;
    }

    try {
      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = 'gift-gallery-test-upi-qr-1inr.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast('Downloaded ₹1.00 test UPI QR code!');
    } catch {
      showToast('Unable to export QR image in this browser.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-3xl border border-gold-light p-12 text-center shadow-xl shadow-burgundy/5">
        <Loader2 className="w-8 h-8 animate-spin text-burgundy mx-auto" />
        <p className="text-xs font-bold text-stone-500 mt-3">
          Loading store payment configuration...
        </p>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={handleSave} className="space-y-6">
      {loadError && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-red-800 text-xs sm:text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <div>
              <p className="font-bold">Could not load payment settings</p>
              <p className="text-xs text-red-700 mt-0.5">{loadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadSettings(true)}
            className="px-4 py-2 rounded-xl bg-white border border-red-200 text-red-700 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-red-100 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light p-5 sm:p-7 shadow-xl shadow-burgundy/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-[0.25em] text-gold">
              Supabase • store_payment_settings
            </span>
            {isDirty ? (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black uppercase">
                Unsaved changes
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-black uppercase inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" /> Synced Live
              </span>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-serif font-black text-burgundy mt-0.5">
            COD &amp; UPI Payment Settings
          </h2>
          <p className="text-xs sm:text-sm text-stone-600 mt-1">
            Configure Cash on Delivery (COD) and live Gift Gallery UPI QR details used by server-verified checkout.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadSettings(true)}
            disabled={loading || saving}
            className="h-11 px-4 rounded-xl border border-gold-light bg-white hover:bg-cream-dark text-burgundy text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          {isDirty && (
            <button
              type="button"
              onClick={handleDiscardChanges}
              disabled={saving}
              className="h-11 px-4 rounded-xl border border-gold-light bg-cream-dark hover:bg-gold/20 text-burgundy text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Discard
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="btn-primary h-11 px-6 text-xs font-black uppercase tracking-wider shrink-0 disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4 text-gold" />
                <span>Save Settings</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Payment Method Toggles */}
      <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light p-5 sm:p-7 shadow-xl shadow-burgundy/5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-serif font-bold text-burgundy">
              Enabled Payment Methods
            </h3>
            <p className="text-xs text-stone-500">
              Toggle Cash on Delivery and UPI QR payments for checkout (at least one must stay active; all orders carry ₹0 delivery charges).
            </p>
          </div>
          {errors.methods && (
            <span className="text-xs font-bold text-red-600 inline-flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" /> {errors.methods}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {[
            {
              key: 'enableCod' as const,
              label: 'Cash on Delivery (COD)',
              desc: 'Pay in cash or UPI upon delivery • ₹0 delivery charges',
              icon: Banknote,
            },
            {
              key: 'enableUpi' as const,
              label: 'UPI & QR Payment',
              desc: 'Dynamic UPI QR, IDs & UPI app button with UTR verification',
              icon: Smartphone,
            },
          ].map((item) => {
            const enabled = form[item.key];
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() => {
                  setForm((prev) => ({ ...prev, [item.key]: !prev[item.key] }));
                  clearFieldError('methods');
                }}
                className={`text-left p-4 rounded-2xl border-2 transition-all flex items-start justify-between gap-3 ${
                  enabled
                    ? 'border-burgundy bg-cream-dark/70 shadow-sm'
                    : 'border-gold-light/60 bg-white opacity-75 hover:opacity-100'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      enabled ? 'bg-burgundy text-gold' : 'bg-stone-100 text-stone-400'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-burgundy truncate">{item.label}</p>
                    <p className="text-[11px] text-stone-500 mt-0.5 leading-snug">{item.desc}</p>
                  </div>
                </div>
                <span
                  className={`mt-1 w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                    enabled ? 'bg-emerald-600 justify-end' : 'bg-stone-300 justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Payee, UPI & Preview Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 space-y-6">
          <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light p-5 sm:p-7 shadow-xl shadow-burgundy/5 space-y-5">
            <h3 className="text-base sm:text-lg font-serif font-bold text-burgundy border-b border-gold-light/50 pb-3">
              Payee &amp; UPI Details
            </h3>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                    Primary Payee / Business Name *
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    className={`input-field ${errors.payeeName ? 'border-red-500' : ''}`}
                    placeholder="Gift Gallery"
                    value={form.payeeName}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, payeeName: e.target.value }));
                      clearFieldError('payeeName');
                    }}
                  />
                  {errors.payeeName && (
                    <p className="text-[11px] font-bold text-red-600">{errors.payeeName}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                    Primary UPI ID (format: name@bank) {form.enableUpi ? '*' : ''}
                  </label>
                  <input
                    type="text"
                    maxLength={128}
                    className={`input-field font-mono ${errors.primaryUpiId ? 'border-red-500' : ''}`}
                    placeholder="e.g. giftgallery@pty"
                    value={form.primaryUpiId}
                    onChange={(e) => {
                      setForm((prev) => ({
                        ...prev,
                        primaryUpiId: e.target.value.replace(/\s+/g, ''),
                      }));
                      clearFieldError('primaryUpiId');
                    }}
                  />
                  {errors.primaryUpiId ? (
                    <p className="text-[11px] font-bold text-red-600">{errors.primaryUpiId}</p>
                  ) : (
                    <p className="text-[11px] text-stone-500">
                      Generates primary checkout QR &amp; &quot;Pay with UPI app&quot; button.
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-gold-light/50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-burgundy">Alternate UPI Option (Optional)</p>
                    <p className="text-[11px] text-stone-500">
                      When Secondary UPI ID is filled in, checkout lets customers switch to &quot;Alternate UPI&quot;.
                    </p>
                  </div>
                  {form.secondaryUpiId.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setForm((prev) => ({
                          ...prev,
                          primaryUpiId: prev.secondaryUpiId,
                          secondaryUpiId: prev.primaryUpiId,
                          payeeName: prev.secondaryPayeeName.trim() || prev.payeeName,
                          secondaryPayeeName: prev.payeeName,
                        }));
                        clearFieldError('primaryUpiId');
                        clearFieldError('secondaryUpiId');
                        clearFieldError('payeeName');
                        clearFieldError('secondaryPayeeName');
                        showToast('Swapped Primary and Secondary UPI details — click Save Settings to publish.');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-cream-dark hover:bg-gold/25 border border-gold-light text-[11px] font-bold text-burgundy inline-flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5 text-gold" />
                      Swap Primary &amp; Secondary
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                      Secondary UPI ID (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={128}
                      className={`input-field font-mono ${errors.secondaryUpiId ? 'border-red-500' : ''}`}
                      placeholder="e.g. alternate@ptys"
                      value={form.secondaryUpiId}
                      onChange={(e) => {
                        setForm((prev) => ({
                          ...prev,
                          secondaryUpiId: e.target.value.replace(/\s+/g, ''),
                        }));
                        clearFieldError('secondaryUpiId');
                      }}
                    />
                    {errors.secondaryUpiId && (
                      <p className="text-[11px] font-bold text-red-600">{errors.secondaryUpiId}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                      Secondary Payee Name (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      className={`input-field ${errors.secondaryPayeeName ? 'border-red-500' : ''}`}
                      placeholder="Gift Gallery"
                      value={form.secondaryPayeeName}
                      onChange={(e) => {
                        setForm((prev) => ({ ...prev, secondaryPayeeName: e.target.value }));
                        clearFieldError('secondaryPayeeName');
                      }}
                    />
                    {errors.secondaryPayeeName ? (
                      <p className="text-[11px] font-bold text-red-600">
                        {errors.secondaryPayeeName}
                      </p>
                    ) : (
                      <p className="text-[11px] text-stone-500">
                        Defaults to &quot;Gift Gallery&quot; if left blank.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-gold-light/50">
                <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                  Custom Static QR Image URL (Optional)
                </label>
                <input
                  type="url"
                  maxLength={2048}
                  className={`input-field ${errors.qrImageUrl ? 'border-red-500' : ''}`}
                  placeholder="Leave blank to auto-generate dynamic exact-amount UPI QR"
                  value={form.qrImageUrl}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, qrImageUrl: e.target.value }));
                    clearFieldError('qrImageUrl');
                  }}
                />
                {errors.qrImageUrl ? (
                  <p className="text-[11px] font-bold text-red-600">{errors.qrImageUrl}</p>
                ) : (
                  <p className="text-[11px] text-stone-500">
                    Optional https:// or / image path shown alongside Primary UPI QR on checkout.
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                Payment Instructions (Shown to Customers)
              </label>
              <textarea
                rows={3}
                maxLength={1000}
                className={`input-field h-24 py-3 resize-none ${
                  errors.instructions ? 'border-red-500' : ''
                }`}
                placeholder="Instructions for COD or UPI payment and submitting UTR..."
                value={form.instructions}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, instructions: e.target.value }));
                  clearFieldError('instructions');
                }}
              />
              <div className="flex justify-between text-[10px] text-stone-400">
                <span>Displayed prominently during checkout payment step.</span>
                <span>{form.instructions.length} / 1000</span>
              </div>
              {errors.instructions && (
                <p className="text-[11px] font-bold text-red-600">{errors.instructions}</p>
              )}
            </div>
          </div>
        </div>

        {/* Right: Customer Checkout Preview */}
        <div className="xl:col-span-5 space-y-6">
          <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light p-5 sm:p-7 shadow-xl shadow-burgundy/5 space-y-5">
            <div className="border-b border-gold-light/50 pb-3">
              <h3 className="text-base sm:text-lg font-serif font-bold text-burgundy">
                Customer Checkout Preview
              </h3>
              <p className="text-[11px] text-stone-500 mt-0.5">
                Live preview of how COD and UPI QR appear on checkout.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-burgundy text-white space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-gold">
                  Live Checkout Status
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold">
                    {form.enableCod ? 'COD Active' : 'COD Off'}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold">
                    {form.enableUpi ? 'UPI Active' : 'UPI Off'}
                  </span>
                </div>
              </div>

              <div className="bg-white text-burgundy rounded-2xl p-4 space-y-3.5">
                {hasValidPrimaryUpi ? (
                  <>
                    <div className="flex flex-col sm:flex-row items-center gap-4">
                      <div className="p-2 rounded-xl bg-white border border-gold-light shadow-xs shrink-0">
                        <QRCodeSVG
                          value={testQrLink}
                          size={112}
                          level="M"
                          bgColor="#FFFFFF"
                          fgColor="#1A0505"
                        />
                      </div>
                      <div className="min-w-0 space-y-1 text-center sm:text-left">
                        <p className="font-serif font-bold text-sm truncate">
                          {form.payeeName || 'Gift Gallery'}
                        </p>
                        <p className="text-[10px] font-black uppercase tracking-wider text-stone-400">
                          Primary UPI ID (₹1.00 Test QR)
                        </p>
                        <div className="flex items-center justify-center sm:justify-start gap-1.5">
                          <p className="font-mono text-xs font-bold text-stone-800 truncate">
                            {form.primaryUpiId}
                          </p>
                          <button
                            type="button"
                            onClick={() => handleCopyValue(form.primaryUpiId, 'Primary UPI ID')}
                            className="p-1 rounded-md bg-cream-dark hover:bg-gold/25 border border-gold-light text-burgundy shrink-0"
                            aria-label="Copy Primary UPI ID"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </div>
                        <p className="text-[11px] text-emerald-700 font-bold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          Checkout QR updates automatically
                        </p>
                      </div>
                    </div>

                    <div ref={testQrCanvasWrapRef} className="hidden" aria-hidden="true">
                      <QRCodeCanvas
                        value={testQrLink}
                        size={512}
                        level="M"
                        includeMargin
                        bgColor="#FFFFFF"
                        fgColor="#1A0505"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadTestQr}
                        className="w-full py-2.5 px-3 rounded-xl bg-cream-dark hover:bg-gold/25 border border-gold-light text-burgundy font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5 text-gold" />
                        <span>Download QR (₹1 Test)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyValue(testQrLink, '₹1 Test UPI link')}
                        className="w-full py-2.5 px-3 rounded-xl bg-white hover:bg-cream-dark border border-gold-light text-burgundy font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5 text-burgundy" />
                        <span>Copy Test UPI Link</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1.5">
                    <div className="flex items-center gap-2 font-bold text-xs">
                      <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                      <span>Primary UPI ID Not Configured</span>
                    </div>
                    <p className="text-[11px] text-amber-800">
                      {upiValidationError ||
                        'Enter a valid UPI ID (e.g. name@bank) to enable and test dynamic UPI QR payments.'}
                    </p>
                  </div>
                )}

                {form.secondaryUpiId.trim() && (
                  <div className="pt-3 border-t border-gold-light/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider text-burgundy">
                        Alternate UPI Preview
                      </span>
                      <span className="text-[10px] font-bold text-stone-500 truncate max-w-[160px]">
                        {form.secondaryPayeeName.trim() || 'Gift Gallery'}
                      </span>
                    </div>

                    {hasValidSecondaryUpi ? (
                      <div className="flex items-center gap-3 bg-cream-dark/60 p-3 rounded-xl border border-gold-light/60">
                        <div className="p-1.5 rounded-lg bg-white border border-gold-light shrink-0">
                          <QRCodeSVG
                            value={alternateTestQrLink}
                            size={76}
                            level="M"
                            bgColor="#FFFFFF"
                            fgColor="#1A0505"
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <p className="font-mono text-xs font-bold text-burgundy truncate">
                            {form.secondaryUpiId.trim()}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyValue(form.secondaryUpiId.trim(), 'Alternate UPI ID')
                              }
                              className="px-2 py-1 rounded-lg bg-white hover:bg-gold/20 border border-gold-light text-[10px] font-bold text-burgundy inline-flex items-center gap-1"
                            >
                              <Copy className="w-3 h-3" /> Copy ID
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyValue(alternateTestQrLink, 'Alternate ₹1 Test UPI link')
                              }
                              className="px-2 py-1 rounded-lg bg-white hover:bg-gold/20 border border-gold-light text-[10px] font-bold text-burgundy inline-flex items-center gap-1"
                            >
                              <Copy className="w-3 h-3" /> Copy Link
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                        {secondaryUpiValidationError}
                      </p>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-stone-500">
                  Customers see enabled COD and UPI options computed against server-verified order totals.
                </p>
              </div>

              <div className="flex items-start gap-2 text-[11px] text-white/80">
                <Info className="w-3.5 h-3.5 text-gold shrink-0 mt-0.5" />
                <span>
                  Mobile customers receive a direct &quot;Pay with UPI app&quot; button linked to{' '}
                  <strong className="font-mono text-gold">
                    {form.primaryUpiId || 'Primary UPI ID'}
                  </strong>
                  , followed by UTR verification.
                </span>
              </div>
            </div>
          </div>

          {form.updatedAt && (
            <div className="px-4 py-3 rounded-2xl bg-white border border-gold-light text-[11px] text-stone-500 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-gold" />
                Last saved:{' '}
                <strong className="text-burgundy">
                  {new Date(form.updatedAt).toLocaleString('en-IN')}
                </strong>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Save Action */}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="btn-primary h-12 px-8 text-xs font-black uppercase tracking-widest disabled:opacity-50"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Saving Payment Settings...</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4 text-gold" />
              <span>Save Payment Settings</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
};
