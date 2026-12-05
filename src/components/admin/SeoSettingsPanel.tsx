import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Share2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { uploadProductImages } from '../../services/productService';
import {
  DEFAULT_SEO_SETTINGS,
  getSeoSettings,
  saveSeoSettings,
  subscribeSeoSettings,
  validateSeoSettings,
} from '../../services/seoService';
import { SeoSettings } from '../../types/store';
import { extractErrorMessage } from '../../utils/formatters';

function areSeoEqual(a: SeoSettings, b: SeoSettings): boolean {
  return (
    a.siteName === b.siteName &&
    a.siteTitle === b.siteTitle &&
    a.metaDescription === b.metaDescription &&
    a.keywords === b.keywords &&
    a.ogTitle === b.ogTitle &&
    a.ogDescription === b.ogDescription &&
    a.ogImage === b.ogImage &&
    a.twitterCard === b.twitterCard &&
    a.canonicalBaseUrl === b.canonicalBaseUrl &&
    a.robots === b.robots
  );
}

export const SeoSettingsPanel: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [form, setForm] = useState<SeoSettings>(DEFAULT_SEO_SETTINGS);
  const [savedBaseline, setSavedBaseline] = useState<SeoSettings>(DEFAULT_SEO_SETTINGS);
  const [remoteUpdate, setRemoteUpdate] = useState<SeoSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const isDirty = useMemo(() => !areSeoEqual(form, savedBaseline), [form, savedBaseline]);
  const isDirtyRef = useRef(false);
  isDirtyRef.current = isDirty;

  useEffect(() => {
    const unsub = subscribeSeoSettings(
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
        console.error('Failed to subscribe to SEO settings:', err);
        setLoadError(extractErrorMessage(err) || 'Failed to load SEO settings from Firestore.');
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
      const fresh = await getSeoSettings();
      setSavedBaseline(fresh);
      setForm(fresh);
      setRemoteUpdate(null);
      setErrors({});
      showToast('Reloaded latest SEO settings.');
    } catch (err) {
      const msg = extractErrorMessage(err);
      setLoadError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDiscardChanges = () => {
    setForm(savedBaseline);
    setRemoteUpdate(null);
    setErrors({});
    showToast('Discarded unsaved SEO changes.');
  };

  const handleResetDefaults = () => {
    setForm({ ...DEFAULT_SEO_SETTINGS });
    setErrors({});
    showToast('Loaded default SEO template. Click Save & Publish to apply.');
  };

  const handleUploadOgImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please select a JPEG, PNG, or WebP image file.', 'error');
      return;
    }
    setUploadingImage(true);
    try {
      const [url] = await uploadProductImages([file], 'SEO_SOCIAL_BANNER');
      if (url) {
        setForm((prev) => ({ ...prev, ogImage: url }));
        clearFieldError('ogImage');
        showToast('Social banner image uploaded! Click Save & Publish SEO to go live.');
      }
    } catch (err) {
      showToast(extractErrorMessage(err) || 'Could not upload social image.', 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const validation = validateSeoSettings(form);
    if (!validation.valid) {
      setErrors(validation.errors);
      showToast(validation.firstError || 'Please fix the highlighted SEO fields.', 'error');
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const saved = await saveSeoSettings(form, user?.email || undefined);
      setSavedBaseline(saved);
      setForm(saved);
      setRemoteUpdate(null);
      showToast('Global SEO & meta tags published live!');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light p-8 sm:p-12 flex items-center justify-center gap-3 text-burgundy font-bold text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-gold" />
        Loading global SEO &amp; marketing settings...
      </div>
    );
  }

  const titleLen = form.siteTitle.trim().length;
  const descLen = form.metaDescription.trim().length;
  const previewTitle = form.ogTitle.trim() || form.siteTitle.trim() || DEFAULT_SEO_SETTINGS.siteTitle;
  const previewDesc =
    form.ogDescription.trim() || form.metaDescription.trim() || DEFAULT_SEO_SETTINGS.metaDescription;
  const previewHost =
    form.canonicalBaseUrl.trim().replace(/^https?:\/\//i, '') ||
    (typeof window !== 'undefined' ? window.location.host : 'giftgallery.in');

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {loadError && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-red-800 text-xs sm:text-sm font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={handleReloadLatest}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-red-200 text-xs font-bold text-red-800 hover:bg-red-100 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      )}

      {remoteUpdate && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-amber-900 text-xs sm:text-sm font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              Another admin session updated SEO settings while you have unsaved edits.
            </span>
          </div>
          <button
            type="button"
            onClick={handleReloadLatest}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-900 text-white text-xs font-bold hover:bg-amber-800 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Load Latest
          </button>
        </div>
      )}

      {/* Header Card */}
      <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light shadow-xl shadow-burgundy/5 p-5 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-gold-light/50">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cream-dark border border-gold-light text-[10px] font-black uppercase tracking-widest text-burgundy">
              <Globe className="w-3 h-3 text-gold" /> Live Firestore Marketing &amp; SEO
            </div>
            <h2 className="text-xl sm:text-2xl font-serif font-black text-burgundy">
              Global SEO Meta Tags &amp; Social Cards
            </h2>
            <p className="text-xs sm:text-sm text-stone-600">
              Update your store title, search description, keywords, and social sharing preview
              dynamically without redeploying code.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-cream-dark border border-gold-light text-xs font-bold text-burgundy hover:bg-gold/15 inline-flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Defaults
            </button>
            {isDirty && (
              <button
                type="button"
                onClick={handleDiscardChanges}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-stone-100 text-xs font-bold text-stone-700 hover:bg-stone-200 transition-colors"
              >
                Discard
              </button>
            )}
            <button
              type="submit"
              disabled={saving || uploadingImage}
              className="btn-primary min-h-[40px] px-5 py-2 text-xs inline-flex items-center gap-2 disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Publishing...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  Save &amp; Publish SEO
                </>
              )}
            </button>
          </div>
        </div>

        {/* Status Bar */}
        <div className="pt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            {isDirty ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                <AlertCircle className="w-3.5 h-3.5" /> Unsaved Changes
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-green-50 border border-green-200 text-green-800 font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" /> Synced Live in Firestore (settings/seo)
              </span>
            )}
          </div>
          {savedBaseline.updatedAt && (
            <span className="text-[11px] text-stone-500 font-medium">
              Last published:{' '}
              {new Date(savedBaseline.updatedAt).toLocaleString('en-IN', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
              {savedBaseline.updatedBy ? ` by ${savedBaseline.updatedBy}` : ''}
            </span>
          )}
        </div>
      </div>

      {/* Main Grid: Search Meta Tags + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 space-y-6">
          {/* Core Search Tags */}
          <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light shadow-xl shadow-burgundy/5 p-5 sm:p-7 space-y-5">
            <div className="flex items-center gap-2 pb-3 border-b border-gold-light/40">
              <Search className="w-4 h-4 text-gold" />
              <h3 className="text-base sm:text-lg font-serif font-bold text-burgundy">
                Search Engine Metadata (Google &amp; Bing)
              </h3>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-burgundy">
                Brand / Site Name (`og:site_name`)
              </label>
              <input
                type="text"
                value={form.siteName}
                maxLength={80}
                onChange={(e) => {
                  setForm({ ...form, siteName: e.target.value });
                  clearFieldError('siteName');
                }}
                placeholder="Gift Gallery"
                className={`input-field ${errors.siteName ? 'border-red-400 focus:border-red-500' : ''}`}
              />
              {errors.siteName && <p className="text-xs font-bold text-red-600">{errors.siteName}</p>}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-black uppercase tracking-wider text-burgundy">
                  Global Site Title (`&lt;title&gt;`)
                </label>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                    titleLen >= 30 && titleLen <= 65
                      ? 'bg-green-50 text-green-700'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {titleLen} chars (ideal 30–60)
                </span>
              </div>
              <input
                type="text"
                value={form.siteTitle}
                maxLength={140}
                onChange={(e) => {
                  setForm({ ...form, siteTitle: e.target.value });
                  clearFieldError('siteTitle');
                }}
                placeholder="Gift Gallery – Best Gift Store in Andheri East, Mumbai"
                className={`input-field ${errors.siteTitle ? 'border-red-400 focus:border-red-500' : ''}`}
              />
              {errors.siteTitle && (
                <p className="text-xs font-bold text-red-600">{errors.siteTitle}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-black uppercase tracking-wider text-burgundy">
                  Global Meta Description (`meta[name=&quot;description&quot;]`)
                </label>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                    descLen >= 120 && descLen <= 165
                      ? 'bg-green-50 text-green-700'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {descLen} chars (ideal 120–160)
                </span>
              </div>
              <textarea
                rows={3}
                value={form.metaDescription}
                maxLength={320}
                onChange={(e) => {
                  setForm({ ...form, metaDescription: e.target.value });
                  clearFieldError('metaDescription');
                }}
                placeholder="Summarize your storefront offerings and delivery promise in 1–2 sentences..."
                className={`input-field resize-none py-3 ${
                  errors.metaDescription ? 'border-red-400 focus:border-red-500' : ''
                }`}
              />
              {errors.metaDescription && (
                <p className="text-xs font-bold text-red-600">{errors.metaDescription}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-burgundy">
                SEO Keywords (`meta[name=&quot;keywords&quot;]`)
              </label>
              <textarea
                rows={2}
                value={form.keywords}
                maxLength={500}
                onChange={(e) => setForm({ ...form, keywords: e.target.value })}
                placeholder="Gift Gallery, luxury gift hampers Mumbai, personalized gifts..."
                className="input-field resize-none py-2.5 text-sm"
              />
              <p className="text-[11px] text-stone-500">
                Separate keywords or phrases with commas (max 500 characters).
              </p>
            </div>
          </div>

          {/* OpenGraph & Social Card Settings */}
          <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light shadow-xl shadow-burgundy/5 p-5 sm:p-7 space-y-5">
            <div className="flex items-center gap-2 pb-3 border-b border-gold-light/40">
              <Share2 className="w-4 h-4 text-gold" />
              <h3 className="text-base sm:text-lg font-serif font-bold text-burgundy">
                Social Share Cards (WhatsApp, X/Twitter, Facebook)
              </h3>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-burgundy">
                Social Share Title (`og:title` / `twitter:title`)
              </label>
              <input
                type="text"
                value={form.ogTitle}
                maxLength={140}
                onChange={(e) => setForm({ ...form, ogTitle: e.target.value })}
                placeholder="Leave blank to reuse Global Site Title"
                className="input-field"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-burgundy">
                Social Share Description (`og:description` / `twitter:description`)
              </label>
              <textarea
                rows={2}
                value={form.ogDescription}
                maxLength={320}
                onChange={(e) => setForm({ ...form, ogDescription: e.target.value })}
                placeholder="Leave blank to reuse Global Meta Description"
                className="input-field resize-none py-2.5"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-black uppercase tracking-wider text-burgundy">
                Social Share Image (`og:image` / `twitter:image`)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={form.ogImage}
                  maxLength={2048}
                  onChange={(e) => {
                    setForm({ ...form, ogImage: e.target.value });
                    clearFieldError('ogImage');
                  }}
                  placeholder="/assets/images/luxury_wrapped_gifts_1794082410574.jpg or https://..."
                  className={`input-field flex-1 text-xs font-mono ${
                    errors.ogImage ? 'border-red-400 focus:border-red-500' : ''
                  }`}
                />
                <label className="min-h-[44px] px-4 rounded-xl bg-cream-dark border border-gold-light text-xs font-bold text-burgundy hover:bg-gold/20 cursor-pointer inline-flex items-center justify-center gap-2 shrink-0 transition-colors">
                  {uploadingImage ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 text-gold" />
                  )}
                  <span>{uploadingImage ? 'Uploading...' : 'Upload Banner'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleUploadOgImage}
                    disabled={uploadingImage}
                    className="hidden"
                  />
                </label>
              </div>
              {errors.ogImage && <p className="text-xs font-bold text-red-600">{errors.ogImage}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-black uppercase tracking-wider text-burgundy">
                  Twitter / X Card Style
                </label>
                <select
                  value={form.twitterCard}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      twitterCard: e.target.value === 'summary' ? 'summary' : 'summary_large_image',
                    })
                  }
                  className="input-field text-sm font-semibold"
                >
                  <option value="summary_large_image">Large Image Card (Recommended)</option>
                  <option value="summary">Compact Summary Card</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-black uppercase tracking-wider text-burgundy">
                  Search Indexing (`robots`)
                </label>
                <select
                  value={form.robots}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      robots: e.target.value === 'noindex, nofollow' ? 'noindex, nofollow' : 'index, follow',
                    })
                  }
                  className="input-field text-sm font-semibold"
                >
                  <option value="index, follow">index, follow (Public Storefront)</option>
                  <option value="noindex, nofollow">noindex, nofollow (Hide from Search)</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-burgundy">
                Canonical Base URL (Optional)
              </label>
              <input
                type="url"
                value={form.canonicalBaseUrl}
                maxLength={300}
                onChange={(e) => {
                  setForm({ ...form, canonicalBaseUrl: e.target.value });
                  clearFieldError('canonicalBaseUrl');
                }}
                placeholder="Leave blank to auto-detect current domain"
                className={`input-field text-sm ${
                  errors.canonicalBaseUrl ? 'border-red-400 focus:border-red-500' : ''
                }`}
              />
              {errors.canonicalBaseUrl && (
                <p className="text-xs font-bold text-red-600">{errors.canonicalBaseUrl}</p>
              )}
              <p className="text-[11px] text-stone-500">
                When left blank, canonical &amp; <code>og:url</code> automatically use your active
                site origin + current page route.
              </p>
            </div>
          </div>
        </div>

        {/* Right Column: Live Previews */}
        <div className="xl:col-span-5 space-y-6 xl:sticky xl:top-24">
          {/* Google Search Preview */}
          <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light shadow-xl shadow-burgundy/5 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-gold-light/40">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-gold" />
                <h3 className="text-sm font-black uppercase tracking-wider text-burgundy">
                  Live Google Search Preview
                </h3>
              </div>
              <a
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-bold text-burgundy hover:text-gold inline-flex items-center gap-1"
              >
                Open Site <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-1.5">
              <div className="flex items-center gap-2 text-xs text-stone-600">
                <span className="w-5 h-5 rounded-full bg-burgundy text-gold flex items-center justify-center font-serif font-black text-[10px]">
                  G
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-stone-800 truncate leading-none">
                    {form.siteName || 'Gift Gallery'}
                  </p>
                  <p className="text-[11px] text-stone-500 truncate">https://{previewHost}</p>
                </div>
              </div>
              <p className="text-base sm:text-lg font-medium text-[#1a0dab] leading-snug line-clamp-2">
                {form.siteTitle || DEFAULT_SEO_SETTINGS.siteTitle}
              </p>
              <p className="text-xs text-[#4d5156] leading-relaxed line-clamp-3">
                {form.metaDescription || DEFAULT_SEO_SETTINGS.metaDescription}
              </p>
            </div>
          </div>

          {/* Social Share Card Preview */}
          <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light shadow-xl shadow-burgundy/5 p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-gold-light/40">
              <ImageIcon className="w-4 h-4 text-gold" />
              <h3 className="text-sm font-black uppercase tracking-wider text-burgundy">
                Social Link Card Preview
              </h3>
            </div>

            <div className="rounded-2xl overflow-hidden border border-stone-200 bg-white shadow-xs">
              {form.ogImage ? (
                <div className="aspect-[1.91/1] bg-cream-dark overflow-hidden">
                  <img
                    src={form.ogImage}
                    alt="Social Share Preview"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.opacity = '0.25';
                    }}
                  />
                </div>
              ) : (
                <div className="aspect-[1.91/1] bg-cream-dark flex items-center justify-center text-stone-400 text-xs font-semibold">
                  No OpenGraph image set
                </div>
              )}
              <div className="p-3.5 bg-stone-50 border-t border-stone-200 space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500 truncate">
                  {previewHost}
                </p>
                <p className="text-sm font-bold text-stone-900 leading-snug line-clamp-2">
                  {previewTitle}
                </p>
                <p className="text-xs text-stone-600 line-clamp-2 leading-relaxed">{previewDesc}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
};
