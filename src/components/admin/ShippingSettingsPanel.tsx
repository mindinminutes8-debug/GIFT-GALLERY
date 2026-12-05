import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  getShippingSettings,
  saveShippingSettings,
  subscribeShippingSettings,
  validateShippingSettings,
} from '../../services/shippingService';
import { ShippingSettings } from '../../types/store';
import { extractErrorMessage } from '../../utils/formatters';
import { DEFAULT_SHIPPING_SETTINGS } from '../../utils/shipping';

function areTimelinesEqual(a: ShippingSettings, b: ShippingSettings): boolean {
  return (
    a.zone1Timeline === b.zone1Timeline &&
    a.zone2Timeline === b.zone2Timeline &&
    a.zone3Timeline === b.zone3Timeline
  );
}

export const ShippingSettingsPanel: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [form, setForm] = useState<ShippingSettings>(DEFAULT_SHIPPING_SETTINGS);
  const [savedBaseline, setSavedBaseline] = useState<ShippingSettings>(DEFAULT_SHIPPING_SETTINGS);
  const [remoteUpdate, setRemoteUpdate] = useState<ShippingSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const isDirty = useMemo(() => !areTimelinesEqual(form, savedBaseline), [form, savedBaseline]);
  const isDirtyRef = useRef(false);
  isDirtyRef.current = isDirty;

  useEffect(() => {
    const unsub = subscribeShippingSettings(
      (data) => {
        setLoadError(null);
        setSavedBaseline(data);
        if (isDirtyRef.current) {
          setRemoteUpdate(data);
        } else {
          setForm(data);
          setRemoteUpdate(null);
        }
        setLoading(false);
      },
      (err) => {
        setLoadError(extractErrorMessage(err) || 'Failed to load delivery settings.');
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const clearFieldError = (field: string) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const copy = { ...prev };
      delete copy[field];
      return copy;
    });
  };

  const handleReloadLatest = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const fresh = await getShippingSettings();
      setSavedBaseline(fresh);
      setForm(fresh);
      setRemoteUpdate(null);
      setErrors({});
      showToast('Reloaded latest delivery timeline settings.');
    } catch (err) {
      const msg = extractErrorMessage(err);
      setLoadError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleResetDefaults = () => {
    setForm({ ...DEFAULT_SHIPPING_SETTINGS });
    setErrors({});
    showToast('Default delivery timelines loaded — click Save Changes to publish.');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const zeroChargePayload: ShippingSettings = {
      ...form,
      pricingMode: 'flat',
      freeShippingThreshold: 0,
      flatShippingFee: 0,
      zone1Fee: 0,
      zone2Fee: 0,
      zone3Fee: 0,
    };

    const validation = validateShippingSettings(zeroChargePayload);
    if (!validation.valid) {
      setErrors(validation.errors);
      showToast(validation.firstError || 'Please fix highlighted errors.', 'error');
      return;
    }

    setSaving(true);
    try {
      const saved = await saveShippingSettings(zeroChargePayload);
      setSavedBaseline(saved);
      setForm(saved);
      setRemoteUpdate(null);
      setErrors({});
      showToast('Delivery timelines saved! All orders remain FREE (₹0 shipping).');
    } catch (err) {
      showToast(extractErrorMessage(err) || 'Failed to save delivery settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-3xl border border-gold-light p-10 flex items-center justify-center gap-3 text-burgundy">
        <Loader2 className="w-5 h-5 animate-spin text-gold" />
        <span className="text-sm font-bold">Loading delivery configuration...</span>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="bg-white rounded-3xl border border-gold-light p-5 sm:p-8 shadow-xl shadow-burgundy/5 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gold-light/60 pb-5">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cream-dark border border-gold-light text-[10px] font-black uppercase tracking-widest text-burgundy">
              <Truck className="w-3 h-3 text-gold" /> Storefront Delivery Settings
            </div>
            <h2 className="text-2xl sm:text-3xl font-serif font-black text-burgundy">
              Delivery Timelines
            </h2>
            <p className="text-xs sm:text-sm text-stone-600">
              Manage estimated delivery timelines across India.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleReloadLatest}
              className="px-3.5 py-2 rounded-xl border border-gold-light bg-cream-dark hover:bg-white text-xs font-bold text-burgundy inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Reload
            </button>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="px-3.5 py-2 rounded-xl border border-gold-light bg-white hover:bg-cream-dark text-xs font-bold text-stone-600 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Defaults
            </button>
          </div>
        </div>

        {loadError && (
          <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex items-center gap-2.5 text-xs text-red-800 font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{loadError}</span>
          </div>
        )}

        {remoteUpdate && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
            <span className="font-semibold">
              Another admin session updated delivery settings in Firestore.
            </span>
            <button
              type="button"
              onClick={() => {
                setForm(remoteUpdate);
                setRemoteUpdate(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-900 text-white font-bold"
            >
              Load Latest
            </button>
          </div>
        )}

        {/* Zone Timelines */}
        <div className="space-y-3">
          <h3 className="text-sm font-black uppercase tracking-wider text-burgundy">
            Estimated Delivery Timelines (Dispatched from Andheri East, Mumbai 400059)
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Zone 1 */}
            <div className="p-4 rounded-2xl border border-gold-light bg-white space-y-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                  Zone 1 • Local
                </span>
                <p className="font-bold text-sm text-burgundy mt-1.5">Mumbai &amp; MMR Local</p>
                <p className="text-[11px] text-stone-500">
                  Pincodes: 400xxx, 401xxx, 4102xx, 421xxx
                </p>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-stone-600 block">
                  Delivery Timeline
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.zone1Timeline}
                  onChange={(e) => {
                    clearFieldError('zone1Timeline');
                    setForm((p) => ({ ...p, zone1Timeline: e.target.value }));
                  }}
                  className="input-field text-xs"
                />
                {errors.zone1Timeline && (
                  <p className="text-[11px] font-bold text-red-600">{errors.zone1Timeline}</p>
                )}
              </div>
            </div>

            {/* Zone 2 */}
            <div className="p-4 rounded-2xl border border-gold-light bg-white space-y-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-burgundy bg-cream-dark border border-gold-light px-2 py-0.5 rounded">
                  Zone 2 • Regional &amp; Metro
                </span>
                <p className="font-bold text-sm text-burgundy mt-1.5">
                  Maharashtra &amp; Metro Cities
                </p>
                <p className="text-[11px] text-stone-500">
                  Pune, Delhi NCR, Bengaluru, Hyderabad, Chennai, Kolkata
                </p>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-stone-600 block">
                  Delivery Timeline
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.zone2Timeline}
                  onChange={(e) => {
                    clearFieldError('zone2Timeline');
                    setForm((p) => ({ ...p, zone2Timeline: e.target.value }));
                  }}
                  className="input-field text-xs"
                />
                {errors.zone2Timeline && (
                  <p className="text-[11px] font-bold text-red-600">{errors.zone2Timeline}</p>
                )}
              </div>
            </div>

            {/* Zone 3 */}
            <div className="p-4 rounded-2xl border border-gold-light bg-white space-y-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-stone-700 bg-stone-100 border border-stone-200 px-2 py-0.5 rounded">
                  Zone 3 • National
                </span>
                <p className="font-bold text-sm text-burgundy mt-1.5">Rest of India</p>
                <p className="text-[11px] text-stone-500">
                  All other serviceable Indian pincodes
                </p>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-stone-600 block">
                  Delivery Timeline
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.zone3Timeline}
                  onChange={(e) => {
                    clearFieldError('zone3Timeline');
                    setForm((p) => ({ ...p, zone3Timeline: e.target.value }));
                  }}
                  className="input-field text-xs"
                />
                {errors.zone3Timeline && (
                  <p className="text-[11px] font-bold text-red-600">{errors.zone3Timeline}</p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Save Bar */}
        <div className="pt-4 border-t border-gold-light/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-stone-500">
            <ShieldCheck className="w-4 h-4 text-gold shrink-0" />
            <span>
              {savedBaseline.updatedAt
                ? `Last saved ${new Date(savedBaseline.updatedAt).toLocaleString('en-IN')}${
                    savedBaseline.updatedBy ? ` by ${savedBaseline.updatedBy}` : ''
                  }`
                : `Using defaults • Signed in as ${user?.email || 'Admin'}`}
            </span>
          </div>

          <button
            type="submit"
            disabled={saving || !isDirty}
            className="btn-primary px-6 py-3 text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'Saving...' : isDirty ? 'Save Delivery Timelines' : 'Saved'}</span>
          </button>
        </div>
      </div>
    </form>
  );
};
