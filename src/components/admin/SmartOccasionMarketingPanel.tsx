import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Gift,
  Loader2,
  Lock,
  MessageCircle,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { CATEGORIES } from '../../data/storeConfig';
import {
  createCampaign,
  createOccasion,
  createOffer,
  deleteCampaign,
  downloadMarketingCustomersCsv,
  fetchCampaigns,
  fetchMarketingCustomers,
  fetchMarketingOverview,
  fetchOccasions,
  fetchOffers,
  revokeOffer,
  triggerDailyMarketingRun,
  updateCampaign,
  updateCampaignStatus,
  updateMarketingSettings,
  updateOccasion,
} from '../../services/occasionMarketingService';
import type {
  AdminPersonalizedOfferItem,
  CampaignSettingsRecord,
  MarketingCustomerRow,
  MarketingOverviewMetrics,
  OccasionCalendarItem,
  OccasionCampaignItem,
  WhatsAppConfigStatus,
  WhatsAppLogRecord,
} from '../../types/marketing';
import { formatINR } from '../../utils/formatters';

type SubTab = 'overview' | 'calendar' | 'campaigns' | 'offers' | 'customers';

const SEGMENT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'all_consented', label: 'All Consented Customers' },
  { value: 'new_customers', label: 'New Customers' },
  { value: 'returning_customers', label: 'Returning Customers (2–3 orders)' },
  { value: 'regular_customers', label: 'Regular Customers (4+ orders)' },
  { value: 'high_value_customers', label: 'High-Value Customers' },
  { value: 'inactive_90d_customers', label: 'Inactive Customers (90+ days)' },
  { value: 'never_purchased_customers', label: 'Never Purchased Customers' },
  { value: 'upcoming_birthdays', label: 'Upcoming Birthdays (14d)' },
  { value: 'upcoming_anniversaries', label: 'Upcoming Anniversaries (14d)' },
  { value: 'festival_campaign_customers', label: 'Festival Campaign Customers' },
];

const FORBIDDEN_COPY_REGEX =
  /(\d+\s*%|(?:₹|rs\.?|inr)\s*\d+|\b\d+\s*(?:rupees?|off|discount)\b|\b(?:flat|upto|up\s+to)\s+\d+|\b(?:percent|percentage)\b)/i;

const DEFAULT_SURPRISE_TEMPLATE =
  'Warm wishes from Gift Gallery! A special surprise is waiting for you to make your celebration even more memorable. Explore our curated gifts today — your exclusive benefit will apply automatically at checkout.';

interface CampaignFormState {
  id: string | null;
  name: string;
  occasion_id: string;
  target_segment: string;
  status: OccasionCampaignItem['status'];
  whatsapp_template_name: string;
  whatsapp_template_language: string;
  message_preview: string;
  advance_days: number[];
  schedule_start_date: string;
  schedule_end_date: string;
  internal_discount_type: 'percentage' | 'fixed';
  internal_discount_value: string;
  min_order_amount: string;
  max_discount_amount: string;
  eligible_category_slugs: string[];
  offer_validity_days: string;
  max_redemptions_per_customer: string;
  allow_stacking: boolean;
  priority: string;
}

const emptyCampaignForm = (): CampaignFormState => ({
  id: null,
  name: '',
  occasion_id: '',
  target_segment: 'all_consented',
  status: 'draft',
  whatsapp_template_name: 'gift_gallery_occasion_surprise',
  whatsapp_template_language: 'en',
  message_preview: DEFAULT_SURPRISE_TEMPLATE,
  advance_days: [3],
  schedule_start_date: '',
  schedule_end_date: '',
  internal_discount_type: 'percentage',
  internal_discount_value: '10',
  min_order_amount: '500',
  max_discount_amount: '500',
  eligible_category_slugs: [],
  offer_validity_days: '7',
  max_redemptions_per_customer: '1',
  allow_stacking: false,
  priority: '10',
});

export const SmartOccasionMarketingPanel: React.FC = () => {
  const { showToast } = useToast();
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [schemaReady, setSchemaReady] = useState(true);
  const [migrationFile, setMigrationFile] = useState('supabase/migrations/20261203_smart_occasion_marketing.sql');
  const [istDate, setIstDate] = useState('');
  const [waConfig, setWaConfig] = useState<WhatsAppConfigStatus | null>(null);
  const [metrics, setMetrics] = useState<MarketingOverviewMetrics | null>(null);
  const [settings, setSettings] = useState<CampaignSettingsRecord | null>(null);
  const [recentLogs, setRecentLogs] = useState<WhatsAppLogRecord[]>([]);

  const [occasions, setOccasions] = useState<OccasionCalendarItem[]>([]);
  const [campaigns, setCampaigns] = useState<OccasionCampaignItem[]>([]);
  const [offers, setOffers] = useState<AdminPersonalizedOfferItem[]>([]);
  const [customers, setCustomers] = useState<MarketingCustomerRow[]>([]);

  const [runningDailyJob, setRunningDailyJob] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Occasion Calendar filter & add form
  const [occasionFilter, setOccasionFilter] = useState<'all' | 'personal' | 'festival' | 'gifting'>('all');
  const [editingOccasionId, setEditingOccasionId] = useState<string | null>(null);
  const [editingOccasionDate, setEditingOccasionDate] = useState('');
  const [newOccasion, setNewOccasion] = useState({
    name: '',
    category: 'festival' as 'personal' | 'festival' | 'gifting',
    recurrence_type: 'lunar_configurable',
    occasion_date: '',
    description: '',
  });
  const [creatingOccasion, setCreatingOccasion] = useState(false);

  // Campaign Editor modal
  const [campaignModalOpen, setCampaignModalOpen] = useState(false);
  const [campaignForm, setCampaignForm] = useState<CampaignFormState>(emptyCampaignForm);
  const [savingCampaign, setSavingCampaign] = useState(false);

  // Manual Offer modal
  const [offerModalOpen, setOfferModalOpen] = useState(false);
  const [offerForm, setOfferForm] = useState({
    customer_id: '',
    occasion_name: 'Special Occasion Surprise',
    internal_discount_type: 'percentage' as 'percentage' | 'fixed',
    internal_discount_value: '10',
    min_order_amount: '500',
    max_discount_amount: '500',
    eligible_category_slugs: [] as string[],
    validity_days: '7',
    max_redemptions: '1',
    allow_stacking: false,
    priority: '20',
  });
  const [savingOffer, setSavingOffer] = useState(false);

  // Customer filters
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerSegment, setCustomerSegment] = useState('all');
  const [customerConsent, setCustomerConsent] = useState('all');
  const [exportingCsv, setExportingCsv] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchMarketingOverview();
      setSchemaReady(data.schemaReady);
      if (data.migrationFile) setMigrationFile(data.migrationFile);
      setIstDate(data.istDate || '');
      setWaConfig(data.whatsappConfig || null);
      if (data.schemaReady) {
        setMetrics(data.metrics || null);
        setSettings(data.settings || null);
        setRecentLogs(data.recentLogs || []);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load marketing overview.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const loadOccasions = useCallback(async () => {
    try {
      const res = await fetchOccasions();
      setOccasions(res.occasions || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load occasions.', 'error');
    }
  }, [showToast]);

  const loadCampaigns = useCallback(async () => {
    try {
      const res = await fetchCampaigns();
      setCampaigns(res.campaigns || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load campaigns.', 'error');
    }
  }, [showToast]);

  const loadOffers = useCallback(async () => {
    try {
      const res = await fetchOffers();
      setOffers(res.offers || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load offers.', 'error');
    }
  }, [showToast]);

  const loadCustomers = useCallback(async () => {
    try {
      const res = await fetchMarketingCustomers({
        search: customerSearch,
        segment: customerSegment,
        consent: customerConsent,
      });
      setCustomers(res.customers || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load customer occasions.', 'error');
    }
  }, [customerSearch, customerSegment, customerConsent, showToast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!schemaReady) return;
    if (subTab === 'calendar') void loadOccasions();
    if (subTab === 'campaigns') {
      void loadCampaigns();
      if (occasions.length === 0) void loadOccasions();
    }
    if (subTab === 'offers') {
      void loadOffers();
      if (customers.length === 0) void loadCustomers();
    }
    if (subTab === 'customers') void loadCustomers();
  }, [subTab, schemaReady, loadOccasions, loadCampaigns, loadOffers, loadCustomers, occasions.length, customers.length]);

  const handleRunDailyJob = async () => {
    setRunningDailyJob(true);
    try {
      const res = await triggerDailyMarketingRun();
      const s = res.summary || {};
      showToast(
        `Daily check complete: ${Number(s.offersCreated || 0)} offer(s) created, ${Number(
          s.messagesSent || 0
        )} WhatsApp sent, ${Number(s.messagesSkipped || 0)} skipped.`
      );
      await loadOverview();
      if (subTab === 'campaigns') await loadCampaigns();
      if (subTab === 'offers') await loadOffers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Daily occasion run failed.', 'error');
    } finally {
      setRunningDailyJob(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    try {
      const res = await updateMarketingSettings(settings);
      setSettings(res.settings);
      showToast('Marketing automation settings updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateOccasion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newOccasion.name.trim().length < 2) {
      showToast('Enter an occasion name.', 'error');
      return;
    }
    setCreatingOccasion(true);
    try {
      await createOccasion({
        name: newOccasion.name.trim(),
        category: newOccasion.category,
        recurrence_type: newOccasion.recurrence_type,
        occasion_date: newOccasion.occasion_date || null,
        description: newOccasion.description.trim(),
      });
      setNewOccasion({
        name: '',
        category: 'festival',
        recurrence_type: 'lunar_configurable',
        occasion_date: '',
        description: '',
      });
      showToast('Occasion added to calendar.');
      await loadOccasions();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add occasion.', 'error');
    } finally {
      setCreatingOccasion(false);
    }
  };

  const handleUpdateOccasionDate = async (id: string) => {
    try {
      await updateOccasion(id, { occasion_date: editingOccasionDate || null });
      setEditingOccasionId(null);
      showToast('Occasion date updated.');
      await loadOccasions();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update occasion.', 'error');
    }
  };

  const handleToggleOccasionActive = async (occ: OccasionCalendarItem) => {
    try {
      await updateOccasion(occ.id, { is_active: !occ.is_active });
      await loadOccasions();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update occasion.', 'error');
    }
  };

  const openNewCampaignModal = () => {
    setCampaignForm(emptyCampaignForm());
    setCampaignModalOpen(true);
  };

  const openEditCampaignModal = (c: OccasionCampaignItem) => {
    setCampaignForm({
      id: c.id,
      name: c.name,
      occasion_id: c.occasion_id || '',
      target_segment: c.target_segment,
      status: c.status,
      whatsapp_template_name: c.whatsapp_template_name,
      whatsapp_template_language: c.whatsapp_template_language || 'en',
      message_preview: c.message_preview,
      advance_days: Array.isArray(c.advance_days) ? c.advance_days : [3],
      schedule_start_date: c.schedule_start_date || '',
      schedule_end_date: c.schedule_end_date || '',
      internal_discount_type: c.internal_discount_type,
      internal_discount_value: String(c.internal_discount_value),
      min_order_amount: String(c.min_order_amount || 0),
      max_discount_amount: c.max_discount_amount ? String(c.max_discount_amount) : '',
      eligible_category_slugs: c.eligible_category_slugs || [],
      offer_validity_days: String(c.offer_validity_days || 7),
      max_redemptions_per_customer: String(c.max_redemptions_per_customer || 1),
      allow_stacking: Boolean(c.allow_stacking),
      priority: String(c.priority || 10),
    });
    setCampaignModalOpen(true);
  };

  const toggleAdvanceDay = (day: number) => {
    setCampaignForm((prev) => {
      const exists = prev.advance_days.includes(day);
      const next = exists ? prev.advance_days.filter((d) => d !== day) : [...prev.advance_days, day];
      return { ...prev, advance_days: next.sort((a, b) => b - a) };
    });
  };

  const copyViolation = useMemo(
    () => FORBIDDEN_COPY_REGEX.test(campaignForm.message_preview),
    [campaignForm.message_preview]
  );

  const handleSaveCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (copyViolation) {
      showToast(
        'WhatsApp message cannot reveal discount %, rupee amounts, or numbers. Use surprise language only.',
        'error'
      );
      return;
    }
    if (campaignForm.advance_days.length === 0) {
      showToast('Select at least one reminder timing.', 'error');
      return;
    }
    setSavingCampaign(true);
    try {
      const payload = {
        name: campaignForm.name.trim(),
        occasion_id: campaignForm.occasion_id || null,
        target_segment: campaignForm.target_segment,
        status: campaignForm.status,
        whatsapp_template_name: campaignForm.whatsapp_template_name.trim(),
        whatsapp_template_language: campaignForm.whatsapp_template_language.trim() || 'en',
        message_preview: campaignForm.message_preview.trim(),
        advance_days: campaignForm.advance_days,
        schedule_start_date: campaignForm.schedule_start_date || null,
        schedule_end_date: campaignForm.schedule_end_date || null,
        internal_discount_type: campaignForm.internal_discount_type,
        internal_discount_value: Number(campaignForm.internal_discount_value),
        min_order_amount: Number(campaignForm.min_order_amount || 0),
        max_discount_amount: campaignForm.max_discount_amount
          ? Number(campaignForm.max_discount_amount)
          : null,
        eligible_category_slugs: campaignForm.eligible_category_slugs,
        offer_validity_days: Number(campaignForm.offer_validity_days || 7),
        max_redemptions_per_customer: Number(campaignForm.max_redemptions_per_customer || 1),
        allow_stacking: campaignForm.allow_stacking,
        priority: Number(campaignForm.priority || 10),
      };

      if (campaignForm.id) {
        await updateCampaign(campaignForm.id, payload);
        showToast('Campaign updated.');
      } else {
        await createCampaign(payload);
        showToast('Campaign created.');
      }
      setCampaignModalOpen(false);
      await loadCampaigns();
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save campaign.', 'error');
    } finally {
      setSavingCampaign(false);
    }
  };

  const handleToggleCampaignStatus = async (c: OccasionCampaignItem) => {
    const nextStatus = c.status === 'active' ? 'paused' : 'active';
    try {
      await updateCampaignStatus(c.id, nextStatus);
      showToast(`Campaign "${c.name}" marked ${nextStatus}.`);
      await loadCampaigns();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  const handleDeleteCampaign = async (c: OccasionCampaignItem) => {
    try {
      await deleteCampaign(c.id);
      showToast(`Campaign "${c.name}" deleted.`);
      await loadCampaigns();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete campaign.', 'error');
    }
  };

  const handleCreateManualOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerForm.customer_id) {
      showToast('Select a customer for this personalized offer.', 'error');
      return;
    }
    setSavingOffer(true);
    try {
      await createOffer({
        customer_id: offerForm.customer_id,
        occasion_name: offerForm.occasion_name.trim(),
        internal_discount_type: offerForm.internal_discount_type,
        internal_discount_value: Number(offerForm.internal_discount_value),
        min_order_amount: Number(offerForm.min_order_amount || 0),
        max_discount_amount: offerForm.max_discount_amount
          ? Number(offerForm.max_discount_amount)
          : null,
        eligible_category_slugs: offerForm.eligible_category_slugs,
        validity_days: Number(offerForm.validity_days || 7),
        max_redemptions: Number(offerForm.max_redemptions || 1),
        allow_stacking: offerForm.allow_stacking,
        priority: Number(offerForm.priority || 20),
      });
      setOfferModalOpen(false);
      showToast('Personalized offer assigned! It will apply automatically at checkout.');
      await loadOffers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create offer.', 'error');
    } finally {
      setSavingOffer(false);
    }
  };

  const handleRevokeOffer = async (id: string) => {
    try {
      await revokeOffer(id);
      showToast('Offer revoked.');
      await loadOffers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not revoke offer.', 'error');
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      await downloadMarketingCustomersCsv({
        search: customerSearch,
        segment: customerSegment,
        consent: customerConsent,
      });
      showToast('Customer occasion CSV exported.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'CSV export failed.', 'error');
    } finally {
      setExportingCsv(false);
    }
  };

  const filteredOccasions = useMemo(() => {
    return occasions.filter((o) => occasionFilter === 'all' || o.category === occasionFilter);
  }, [occasions, occasionFilter]);

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="bg-white rounded-3xl border border-gold-light p-5 sm:p-7 shadow-xl shadow-burgundy/5 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-gold text-[10px] font-black uppercase tracking-widest">
              <Sparkles className="w-3.5 h-3.5" /> Automated Retention & Surprise Engine
            </div>
            <h2 className="text-2xl sm:text-3xl font-serif font-black text-burgundy">
              Smart Occasion Marketing
            </h2>
            <p className="text-xs text-stone-600">
              IST Date: <strong className="font-mono text-burgundy">{istDate || 'Asia/Kolkata'}</strong>{' '}
              • Scheduled Daily Automation: <strong>9:00 AM IST</strong> • Discounts stay hidden in messages and apply automatically at checkout.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="px-3.5 py-2.5 rounded-xl bg-cream-dark hover:bg-gold-light/40 border border-gold-light text-burgundy text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {schemaReady && (
              <button
                type="button"
                onClick={handleRunDailyJob}
                disabled={runningDailyJob}
                className="px-4 py-2.5 rounded-xl bg-burgundy hover:bg-burgundy-light text-white text-xs font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                {runningDailyJob ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" />
                ) : (
                  <Send className="w-3.5 h-3.5 text-gold" />
                )}
                Run Daily Occasion Check Now
              </button>
            )}
          </div>
        </div>

        {/* Sub-navigation tabs */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-gold-light/50">
          {(
            [
              { id: 'overview', label: 'Marketing Overview', icon: BarChart3 },
              { id: 'calendar', label: 'Occasion Calendar', icon: Calendar },
              { id: 'campaigns', label: 'Campaign Management', icon: MessageCircle },
              { id: 'offers', label: 'Offer Management', icon: Tag },
              { id: 'customers', label: 'Customer Occasions', icon: Users },
            ] as Array<{ id: SubTab; label: string; icon: React.ComponentType<{ className?: string }> }>
          ).map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all ${
                  active
                    ? 'bg-burgundy text-gold shadow-sm'
                    : 'bg-cream-dark/60 text-burgundy hover:bg-cream-dark border border-gold-light/50'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Setup Readiness Notices */}
      {!schemaReady && (
        <div className="p-5 rounded-3xl bg-amber-50 border border-amber-300 text-amber-950 space-y-2">
          <div className="flex items-center gap-2 font-black text-sm">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
            Database Migration Required to Activate Smart Occasion Marketing
          </div>
          <p className="text-xs leading-relaxed">
            Run <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono">{migrationFile}</code> in your Supabase Dashboard → SQL Editor to create the occasion tables, customer DOB/consent columns, atomic redemption RPCs, and seeded Indian festival calendar. Then click <strong>Refresh</strong>.
          </p>
        </div>
      )}

      {waConfig && !waConfig.configured && (
        <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-950 text-xs flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">
              Meta WhatsApp Business Cloud API Credentials Not Configured Yet
            </p>
            <p className="text-blue-900/90 leading-relaxed">
              Automatic personalized checkout discounts work immediately once the SQL migration is applied. To enable live WhatsApp template dispatches, set server-side environment secrets:{' '}
              <code className="font-mono">WHATSAPP_ACCESS_TOKEN</code>,{' '}
              <code className="font-mono">WHATSAPP_PHONE_NUMBER_ID</code>,{' '}
              <code className="font-mono">WHATSAPP_WEBHOOK_VERIFY_TOKEN</code>, and{' '}
              <code className="font-mono">WHATSAPP_APP_SECRET</code>.
            </p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-3xl border border-gold-light p-12 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-burgundy" />
          <p className="text-xs font-bold uppercase tracking-widest text-stone-500">
            Loading Smart Occasion Marketing...
          </p>
        </div>
      ) : !schemaReady ? null : (
        <>
          {/* ===================== SUB-TAB A: MARKETING OVERVIEW ===================== */}
          {subTab === 'overview' && metrics && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {[
                  { label: 'Customers with DOB', value: `${metrics.totalCustomersWithDob} / ${metrics.totalCustomers}` },
                  { label: 'WhatsApp Marketing Opt-In', value: metrics.totalMarketingOptIn },
                  { label: 'Birthdays (Today / 7d / 30d)', value: `${metrics.upcomingBirthdaysToday} / ${metrics.upcomingBirthdays7d} / ${metrics.upcomingBirthdays30d}` },
                  { label: 'Upcoming Anniversaries (30d)', value: metrics.upcomingAnniversaries30d },
                  { label: 'Upcoming Festivals (30d)', value: metrics.upcomingFestivals30d },
                  { label: 'Active / Scheduled Campaigns', value: `${metrics.activeCampaignsCount} / ${metrics.scheduledCampaignsCount}` },
                  { label: 'Messages Sent / Delivered', value: `${metrics.messagesSentTotal} / ${metrics.messagesDeliveredTotal}` },
                  { label: 'Messages Failed', value: metrics.messagesFailedTotal },
                  { label: 'Active Personalized Offers', value: metrics.activeOffersCount },
                  { label: 'Offers Redeemed', value: metrics.offersRedeemedCount },
                  { label: 'Campaign Revenue', value: formatINR(metrics.revenueGeneratedFromCampaigns) },
                  { label: 'Discount Value Given', value: formatINR(metrics.totalDiscountValueGiven) },
                  { label: 'Offer Conversion Rate', value: `${metrics.conversionRatePct}%` },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-white rounded-2xl border border-gold-light/80 p-4 shadow-xs space-y-1"
                  >
                    <p className="text-[10px] font-black uppercase tracking-wider text-stone-500">
                      {kpi.label}
                    </p>
                    <p className="text-xl sm:text-2xl font-mono font-black text-burgundy">
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Automation Settings */}
              {settings && (
                <form
                  onSubmit={handleSaveSettings}
                  className="bg-white rounded-3xl border border-gold-light p-5 sm:p-6 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-gold-light/40">
                    <h3 className="text-base font-serif font-bold text-burgundy flex items-center gap-2">
                      <Settings className="w-4 h-4 text-gold" /> Automation & Discount Priority Settings
                    </h3>
                    <span className="text-[11px] font-mono text-stone-500">
                      Timezone: {settings.timezone}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-stone-700 mb-1">
                        Daily Schedule Hour (IST)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={settings.daily_run_hour_ist}
                        onChange={(e) =>
                          setSettings({ ...settings, daily_run_hour_ist: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-gold-light bg-cream/30 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-stone-700 mb-1">
                        Max WhatsApp / Customer / Week
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={14}
                        value={settings.max_messages_per_customer_per_week}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            max_messages_per_customer_per_week: Number(e.target.value),
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-gold-light bg-cream/30 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-stone-700 mb-1">
                        Multi-Offer Priority Rule
                      </label>
                      <select
                        value={settings.default_priority_mode}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            default_priority_mode: e.target
                              .value as CampaignSettingsRecord['default_priority_mode'],
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-gold-light bg-cream/30 text-sm"
                      >
                        <option value="highest_discount">Highest Discount Wins</option>
                        <option value="explicit_priority">Highest Priority Score Wins</option>
                        <option value="soonest_expiry">Soonest Expiry Wins</option>
                      </select>
                    </div>
                    <div className="flex flex-col justify-center gap-2 pt-2">
                      <label className="flex items-center gap-2 text-xs font-bold text-stone-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settings.stacking_enabled_globally}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              stacking_enabled_globally: e.target.checked,
                            })
                          }
                        />
                        Allow Offer Stacking Globally
                      </label>
                      <label className="flex items-center gap-2 text-xs font-bold text-stone-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settings.whatsapp_automation_enabled}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              whatsapp_automation_enabled: e.target.checked,
                            })
                          }
                        />
                        Enable Live WhatsApp Dispatch
                      </label>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <p className="text-[11px] text-stone-500">
                      {settings.last_daily_run_at
                        ? `Last automated check: ${new Date(settings.last_daily_run_at).toLocaleString('en-IN')}`
                        : 'No daily check executed yet.'}
                    </p>
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="px-4 py-2 rounded-xl bg-burgundy text-gold hover:bg-burgundy-light text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      {savingSettings ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      Save Settings
                    </button>
                  </div>
                </form>
              )}

              {/* Recent WhatsApp Dispatch Audit Log */}
              <div className="bg-white rounded-3xl border border-gold-light p-5 sm:p-6 space-y-3">
                <h3 className="text-base font-serif font-bold text-burgundy">
                  Recent WhatsApp Dispatch & Audit Log
                </h3>
                {recentLogs.length === 0 ? (
                  <p className="text-xs text-stone-500 py-4">
                    No WhatsApp dispatch records logged yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-cream-dark text-[10px] uppercase tracking-wider text-stone-500">
                        <tr>
                          <th className="px-3 py-2.5">Date</th>
                          <th className="px-3 py-2.5">Phone</th>
                          <th className="px-3 py-2.5">Template</th>
                          <th className="px-3 py-2.5">Occasion Date</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gold-light/30">
                        {recentLogs.map((log) => (
                          <tr key={log.id}>
                            <td className="px-3 py-2 font-mono text-[11px] text-stone-600">
                              {new Date(log.created_at).toLocaleString('en-IN')}
                            </td>
                            <td className="px-3 py-2 font-mono">{log.phone_e164}</td>
                            <td className="px-3 py-2 font-mono">{log.template_name}</td>
                            <td className="px-3 py-2 font-mono">{log.occasion_date}</td>
                            <td className="px-3 py-2">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  log.status === 'delivered' || log.status === 'read' || log.status === 'sent'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : log.status === 'failed'
                                      ? 'bg-red-50 text-red-700'
                                      : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {log.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-stone-600 max-w-xs truncate">
                              {log.error_message || log.meta_message_id || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================== SUB-TAB B: OCCASION CALENDAR ===================== */}
          {subTab === 'calendar' && (
            <div className="space-y-6">
              <div className="bg-white rounded-3xl border border-gold-light p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-lg font-serif font-bold text-burgundy">
                    Configurable Occasion Calendar ({filteredOccasions.length})
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {(['all', 'personal', 'festival', 'gifting'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setOccasionFilter(cat)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize ${
                          occasionFilter === cat
                            ? 'bg-burgundy text-gold'
                            : 'bg-cream-dark text-burgundy'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-cream-dark text-[10px] uppercase tracking-wider text-stone-500">
                      <tr>
                        <th className="px-3 py-3">Occasion</th>
                        <th className="px-3 py-3">Category</th>
                        <th className="px-3 py-3">Date / Recurrence</th>
                        <th className="px-3 py-3">Upcoming (IST)</th>
                        <th className="px-3 py-3">Status</th>
                        <th className="px-3 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gold-light/30">
                      {filteredOccasions.map((occ) => (
                        <tr key={occ.id} className="hover:bg-cream-dark/30">
                          <td className="px-3 py-3">
                            <p className="font-bold text-burgundy">{occ.name}</p>
                            <p className="text-[11px] text-stone-500">{occ.description}</p>
                          </td>
                          <td className="px-3 py-3 capitalize font-semibold">{occ.category}</td>
                          <td className="px-3 py-3 font-mono">
                            {editingOccasionId === occ.id ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="date"
                                  value={editingOccasionDate}
                                  onChange={(e) => setEditingOccasionDate(e.target.value)}
                                  className="px-2 py-1 rounded-lg border border-gold-light text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleUpdateOccasionDate(occ.id)}
                                  className="px-2 py-1 rounded-lg bg-burgundy text-gold text-[10px] font-bold"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingOccasionId(null)}
                                  className="p-1 text-stone-500"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : occ.occasion_date ? (
                              occ.occasion_date
                            ) : occ.month && occ.day ? (
                              `Annual ${String(occ.month).padStart(2, '0')}-${String(occ.day).padStart(2, '0')}`
                            ) : occ.personal_field ? (
                              `Customer ${occ.personal_field}`
                            ) : (
                              'Seasonal / Custom'
                            )}
                          </td>
                          <td className="px-3 py-3">
                            {occ.days_until === 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                                Today!
                              </span>
                            ) : occ.days_until !== null && occ.days_until !== undefined && occ.days_until > 0 ? (
                              <span className="text-stone-700 font-semibold">
                                In {occ.days_until} day(s)
                              </span>
                            ) : (
                              <span className="text-stone-400">Dynamic</span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              onClick={() => void handleToggleOccasionActive(occ)}
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                occ.is_active
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-stone-100 text-stone-500 border border-stone-200'
                              }`}
                            >
                              {occ.is_active ? 'Active' : 'Disabled'}
                            </button>
                          </td>
                          <td className="px-3 py-3 text-right">
                            {occ.category !== 'personal' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingOccasionId(occ.id);
                                  setEditingOccasionDate(occ.occasion_date || '');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-cream-dark text-burgundy hover:bg-gold-light/50 text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <Edit3 className="w-3 h-3" /> Update Date
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Add New Festival / Occasion */}
              <form
                onSubmit={handleCreateOccasion}
                className="bg-white rounded-3xl border border-gold-light p-5 sm:p-6 space-y-4"
              >
                <h3 className="text-base font-serif font-bold text-burgundy flex items-center gap-2">
                  <Plus className="w-4 h-4 text-gold" /> Add Custom Festival or Gifting Occasion
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Occasion Name (e.g. Onam)"
                    value={newOccasion.name}
                    onChange={(e) => setNewOccasion({ ...newOccasion, name: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-gold-light text-xs"
                  />
                  <select
                    value={newOccasion.category}
                    onChange={(e) =>
                      setNewOccasion({
                        ...newOccasion,
                        category: e.target.value as 'personal' | 'festival' | 'gifting',
                      })
                    }
                    className="px-3 py-2 rounded-xl border border-gold-light text-xs"
                  >
                    <option value="festival">Festival / Celebration</option>
                    <option value="gifting">Special Gifting Season</option>
                  </select>
                  <input
                    type="date"
                    value={newOccasion.occasion_date}
                    onChange={(e) => setNewOccasion({ ...newOccasion, occasion_date: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-gold-light text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Short description"
                    value={newOccasion.description}
                    onChange={(e) => setNewOccasion({ ...newOccasion, description: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-gold-light text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingOccasion}
                  className="px-4 py-2 rounded-xl bg-burgundy text-gold text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {creatingOccasion ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Add to Calendar
                </button>
              </form>
            </div>
          )}

          {/* ===================== SUB-TAB C: CAMPAIGN MANAGEMENT ===================== */}
          {subTab === 'campaigns' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-stone-600">
                  Every WhatsApp campaign enforces the <strong>No-Discount-Reveal</strong> policy: discount rates stay strictly internal and unlock automatically at checkout.
                </p>
                <button
                  type="button"
                  onClick={openNewCampaignModal}
                  className="px-4 py-2.5 rounded-xl bg-burgundy text-gold hover:bg-burgundy-light text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Create Occasion Campaign
                </button>
              </div>

              {campaigns.length === 0 ? (
                <div className="bg-white rounded-3xl border border-gold-light p-10 text-center space-y-3">
                  <MessageCircle className="w-10 h-10 text-gold mx-auto" />
                  <p className="text-sm font-bold text-burgundy">No Occasion Campaigns Configured Yet</p>
                  <p className="text-xs text-stone-500 max-w-md mx-auto">
                    Create your first Birthday, Anniversary, or Diwali campaign to automatically issue personalized checkout surprises and send approved WhatsApp templates.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {campaigns.map((c) => (
                    <div
                      key={c.id}
                      className="bg-white rounded-3xl border border-gold-light p-5 space-y-4 shadow-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-base font-serif font-bold text-burgundy">{c.name}</h4>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                c.status === 'active'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : c.status === 'scheduled'
                                    ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                    : c.status === 'paused'
                                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                      : 'bg-stone-100 text-stone-600'
                              }`}
                            >
                              {c.status}
                            </span>
                          </div>
                          <p className="text-xs text-stone-600">
                            Occasion: <strong>{c.occasion?.name || 'Any'}</strong> • Segment:{' '}
                            <strong>{c.target_segment.replace(/_/g, ' ')}</strong> • Reminder Days:{' '}
                            <strong className="font-mono">
                              {(c.advance_days || []).map((d) => (d === 0 ? 'On Day' : `${d}d before`)).join(', ')}
                            </strong>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleToggleCampaignStatus(c)}
                            className="px-3 py-1.5 rounded-xl bg-cream-dark text-burgundy hover:bg-gold-light/40 text-xs font-bold inline-flex items-center gap-1"
                          >
                            {c.status === 'active' ? (
                              <>
                                <Pause className="w-3.5 h-3.5" /> Pause
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5" /> Activate
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditCampaignModal(c)}
                            className="px-3 py-1.5 rounded-xl bg-cream-dark text-burgundy hover:bg-gold-light/40 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCampaign(c)}
                            className="p-2 rounded-xl text-stone-400 hover:text-red-600 hover:bg-red-50"
                            title="Delete Campaign"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                        <div className="p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-1">
                          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
                            WhatsApp Template Preview ({c.whatsapp_template_name})
                          </p>
                          <p className="text-stone-700 leading-relaxed">{c.message_preview}</p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-cream-dark/60 border border-gold-light/60 space-y-1">
                          <p className="text-[10px] font-black uppercase tracking-wider text-burgundy flex items-center gap-1">
                            <Lock className="w-3 h-3 text-gold" /> Internal Offer Rule (Hidden from Customer Messages)
                          </p>
                          <p className="font-bold text-burgundy">
                            {c.internal_discount_type === 'percentage'
                              ? `${c.internal_discount_value}% OFF`
                              : `${formatINR(c.internal_discount_value)} FLAT OFF`}
                            {c.max_discount_amount ? ` (Max ${formatINR(c.max_discount_amount)})` : ''} • Min Order:{' '}
                            {formatINR(c.min_order_amount)} • Valid {c.offer_validity_days}d
                          </p>
                          <p className="text-[11px] text-stone-600">
                            Sent: <strong>{c.stats?.sent || 0}</strong> • Delivered:{' '}
                            <strong>{c.stats?.delivered || 0}</strong> • Offers Issued:{' '}
                            <strong>{c.stats?.offersCreated || 0}</strong> • Redeemed:{' '}
                            <strong>{c.stats?.redemptions || 0}</strong>
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ===================== SUB-TAB D: OFFER MANAGEMENT ===================== */}
          {subTab === 'offers' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-burgundy/10 text-burgundy text-xs font-bold">
                  <Lock className="w-3.5 h-3.5" />
                  Authorized Admin Only — Internal offer percentages & amounts stay hidden until automatic checkout application.
                </div>
                <button
                  type="button"
                  onClick={() => setOfferModalOpen(true)}
                  className="px-4 py-2.5 rounded-xl bg-burgundy text-gold hover:bg-burgundy-light text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Gift className="w-4 h-4" /> Assign Personalized Offer
                </button>
              </div>

              <div className="bg-white rounded-3xl border border-gold-light overflow-hidden shadow-xs">
                {offers.length === 0 ? (
                  <p className="p-8 text-center text-xs text-stone-500">
                    No personalized offers issued yet. Offers are created automatically by active campaigns or manually via "Assign Personalized Offer".
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-cream-dark text-[10px] uppercase tracking-wider text-stone-500">
                        <tr>
                          <th className="px-4 py-3">Customer</th>
                          <th className="px-4 py-3">Occasion</th>
                          <th className="px-4 py-3">Internal Rule (Hidden)</th>
                          <th className="px-4 py-3">Validity</th>
                          <th className="px-4 py-3">Usage</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gold-light/30">
                        {offers.map((o) => (
                          <tr key={o.id}>
                            <td className="px-4 py-3">
                              <p className="font-bold text-burgundy">{o.customer?.full_name || 'Customer'}</p>
                              <p className="text-[11px] text-stone-500">{o.customer?.email || o.customer?.phone}</p>
                            </td>
                            <td className="px-4 py-3 font-semibold">{o.occasion_name}</td>
                            <td className="px-4 py-3 font-mono font-bold text-burgundy">
                              {o.internal_discount_type === 'percentage'
                                ? `${o.internal_discount_value}%`
                                : formatINR(o.internal_discount_value)}
                              {o.max_discount_amount ? ` (cap ${formatINR(o.max_discount_amount)})` : ''}
                              <span className="block font-sans font-normal text-[10px] text-stone-500">
                                Min {formatINR(o.min_order_amount)} • Priority {o.priority}
                                {o.allow_stacking ? ' • Stackable' : ' • Single'}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] text-stone-600">
                              Until {new Date(o.valid_until).toLocaleDateString('en-IN')}
                            </td>
                            <td className="px-4 py-3 font-mono font-bold">
                              {o.redemption_count} / {o.max_redemptions}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  o.status === 'active'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : o.status === 'redeemed'
                                      ? 'bg-blue-50 text-blue-700'
                                      : 'bg-stone-100 text-stone-500'
                                }`}
                              >
                                {o.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right">
                              {o.status === 'active' && (
                                <button
                                  type="button"
                                  onClick={() => void handleRevokeOffer(o.id)}
                                  className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 text-[11px] font-bold"
                                >
                                  Revoke
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================== SUB-TAB E: CUSTOMER OCCASION MANAGEMENT ===================== */}
          {subTab === 'customers' && (
            <div className="space-y-4">
              <div className="bg-white rounded-3xl border border-gold-light p-4 sm:p-5 flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search customer name, mobile, or email..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-gold-light text-xs"
                  />
                </div>
                <select
                  value={customerSegment}
                  onChange={(e) => setCustomerSegment(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-gold-light text-xs"
                >
                  <option value="all">All Segments</option>
                  {SEGMENT_OPTIONS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <select
                  value={customerConsent}
                  onChange={(e) => setCustomerConsent(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-gold-light text-xs"
                >
                  <option value="all">All Consent Statuses</option>
                  <option value="opted_in">WhatsApp Opted In</option>
                  <option value="opted_out">Not Consented / Opted Out</option>
                </select>
                <button
                  type="button"
                  onClick={() => void loadCustomers()}
                  className="px-3.5 py-2 rounded-xl bg-cream-dark text-burgundy text-xs font-bold"
                >
                  Filter
                </button>
                <button
                  type="button"
                  disabled={exportingCsv}
                  onClick={() => void handleExportCsv()}
                  className="px-4 py-2 rounded-xl bg-burgundy text-gold text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {exportingCsv ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Export CSV
                </button>
              </div>

              <div className="bg-white rounded-3xl border border-gold-light overflow-hidden shadow-xs">
                {customers.length === 0 ? (
                  <p className="p-8 text-center text-xs text-stone-500">
                    No customer occasion records match your filter.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-cream-dark text-[10px] uppercase tracking-wider text-stone-500">
                        <tr>
                          <th className="px-4 py-3">Customer</th>
                          <th className="px-4 py-3">DOB & Anniversary</th>
                          <th className="px-4 py-3">Saved Occasions</th>
                          <th className="px-4 py-3">WhatsApp Consent</th>
                          <th className="px-4 py-3">Segments</th>
                          <th className="px-4 py-3">Orders / Spend</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gold-light/30">
                        {customers.map((c) => (
                          <tr key={c.id}>
                            <td className="px-4 py-3">
                              <p className="font-bold text-burgundy">{c.fullName || '—'}</p>
                              <p className="text-[11px] font-mono text-stone-600">{c.phone || '—'}</p>
                              <p className="text-[11px] text-stone-500">{c.email}</p>
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px]">
                              <p>DOB: {c.dateOfBirth || 'Pending'}</p>
                              {c.weddingAnniversary && <p>Anniv: {c.weddingAnniversary}</p>}
                              {c.partnerBirthday && <p>Partner: {c.partnerBirthday}</p>}
                            </td>
                            <td className="px-4 py-3 text-[11px]">
                              {c.savedOccasions.length > 0
                                ? c.savedOccasions.map((o) => `${o.label} (${o.occasion_date})`).join(', ')
                                : '—'}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  c.whatsappMarketingConsent
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-stone-100 text-stone-600'
                                }`}
                              >
                                {c.whatsappMarketingConsent ? 'Opted In' : 'Not Consented'}
                              </span>
                              {c.lastCampaignSentAt && (
                                <span className="block text-[10px] text-stone-400 mt-1">
                                  Last WA: {new Date(c.lastCampaignSentAt).toLocaleDateString('en-IN')}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap gap-1 max-w-[200px]">
                                {c.segments.map((s) => (
                                  <span
                                    key={s}
                                    className="px-1.5 py-0.5 rounded bg-cream-dark text-[10px] font-semibold text-burgundy"
                                  >
                                    {s.replace(/_/g, ' ')}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono">
                              <p className="font-bold text-burgundy">{c.totalOrders} orders</p>
                              <p className="text-[11px] text-stone-600">{formatINR(c.totalSpend)}</p>
                              {c.lastPurchaseAt && (
                                <p className="text-[10px] text-stone-400">
                                  Last: {new Date(c.lastPurchaseAt).toLocaleDateString('en-IN')}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* ===================== CAMPAIGN EDITOR MODAL ===================== */}
      {campaignModalOpen && (
        <div className="fixed inset-0 z-50 bg-burgundy/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-gold-light max-w-3xl w-full my-auto overflow-hidden shadow-2xl">
            <div className="bg-burgundy text-white px-6 py-4 flex items-center justify-between">
              <h3 className="text-lg font-serif font-bold">
                {campaignForm.id ? 'Edit Occasion Campaign' : 'Create Occasion Campaign'}
              </h3>
              <button
                type="button"
                onClick={() => setCampaignModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={handleSaveCampaign}
              className="p-6 space-y-4 max-h-[78vh] overflow-y-auto text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Campaign Name *</label>
                  <input
                    type="text"
                    required
                    value={campaignForm.name}
                    onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })}
                    placeholder="e.g. Customer Birthday Surprise"
                    className="w-full px-3 py-2 rounded-xl border border-gold-light"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Target Occasion</label>
                  <select
                    value={campaignForm.occasion_id}
                    onChange={(e) => setCampaignForm({ ...campaignForm, occasion_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-gold-light"
                  >
                    <option value="">Select Occasion</option>
                    {occasions.map((o) => (
                      <option key={o.id} value={o.id}>
                        [{o.category}] {o.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Target Customer Segment</label>
                  <select
                    value={campaignForm.target_segment}
                    onChange={(e) => setCampaignForm({ ...campaignForm, target_segment: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-gold-light"
                  >
                    {SEGMENT_OPTIONS.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Campaign Status</label>
                  <select
                    value={campaignForm.status}
                    onChange={(e) =>
                      setCampaignForm({
                        ...campaignForm,
                        status: e.target.value as OccasionCampaignItem['status'],
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-gold-light"
                  >
                    <option value="draft">Draft</option>
                    <option value="scheduled">Scheduled</option>
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                  </select>
                </div>
              </div>

              {/* Reminder Timing */}
              <div>
                <label className="block font-bold text-stone-700 mb-1.5">
                  Advance Reminder Schedule (Select desired triggers)
                </label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { day: 7, label: '7 Days Before' },
                    { day: 3, label: '3 Days Before' },
                    { day: 0, label: 'On the Occasion Day' },
                  ].map((opt) => {
                    const checked = campaignForm.advance_days.includes(opt.day);
                    return (
                      <button
                        key={opt.day}
                        type="button"
                        onClick={() => toggleAdvanceDay(opt.day)}
                        className={`px-3 py-1.5 rounded-xl font-bold border ${
                          checked
                            ? 'bg-burgundy text-gold border-burgundy'
                            : 'bg-cream-dark text-stone-700 border-gold-light'
                        }`}
                      >
                        <Clock className="w-3 h-3 inline mr-1" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* WhatsApp Template + Strict No-Discount-Leak Preview */}
              <div className="p-4 rounded-2xl bg-emerald-50/50 border border-emerald-200 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-emerald-950 mb-1">
                      Meta Approved Template Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={campaignForm.whatsapp_template_name}
                      onChange={(e) =>
                        setCampaignForm({ ...campaignForm, whatsapp_template_name: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-emerald-950 mb-1">Template Language</label>
                    <input
                      type="text"
                      value={campaignForm.whatsapp_template_language}
                      onChange={(e) =>
                        setCampaignForm({
                          ...campaignForm,
                          whatsapp_template_language: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-emerald-950 mb-1">
                    WhatsApp Message Preview (NEVER include %, ₹, Rs, or discount amounts)
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={campaignForm.message_preview}
                    onChange={(e) =>
                      setCampaignForm({ ...campaignForm, message_preview: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white"
                  />
                  {copyViolation && (
                    <p className="text-red-700 font-bold mt-1 flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      Policy violation: Remove percentages, currency amounts, or numeric discount text. Use surprise language only.
                    </p>
                  )}
                </div>
              </div>

              {/* Internal Offer Configuration */}
              <div className="p-4 rounded-2xl bg-cream-dark/50 border border-gold-light space-y-3">
                <p className="font-black uppercase tracking-wider text-burgundy flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-gold" /> Internal Automatic Checkout Offer Rules (Admin Only)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">Discount Type</label>
                    <select
                      value={campaignForm.internal_discount_type}
                      onChange={(e) =>
                        setCampaignForm({
                          ...campaignForm,
                          internal_discount_type: e.target.value as 'percentage' | 'fixed',
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-gold-light bg-white"
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed">Fixed Amount (₹)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">
                      Value ({campaignForm.internal_discount_type === 'percentage' ? '%' : '₹'}) *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={campaignForm.internal_discount_type === 'percentage' ? 90 : 100000}
                      required
                      value={campaignForm.internal_discount_value}
                      onChange={(e) =>
                        setCampaignForm({ ...campaignForm, internal_discount_value: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-gold-light bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">Min Order (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={campaignForm.min_order_amount}
                      onChange={(e) =>
                        setCampaignForm({ ...campaignForm, min_order_amount: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-gold-light bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">Max Discount Cap (₹)</label>
                    <input
                      type="number"
                      min={1}
                      placeholder="Optional"
                      value={campaignForm.max_discount_amount}
                      onChange={(e) =>
                        setCampaignForm({ ...campaignForm, max_discount_amount: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-gold-light bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">Validity (Days)</label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={campaignForm.offer_validity_days}
                      onChange={(e) =>
                        setCampaignForm({ ...campaignForm, offer_validity_days: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-gold-light bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">Priority Score</label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={campaignForm.priority}
                      onChange={(e) => setCampaignForm({ ...campaignForm, priority: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-gold-light bg-white"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 font-bold text-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={campaignForm.allow_stacking}
                    onChange={(e) =>
                      setCampaignForm({ ...campaignForm, allow_stacking: e.target.checked })
                    }
                  />
                  Allow stacking with other stackable offers (when global stacking is enabled)
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCampaignModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-cream-dark text-burgundy font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCampaign || copyViolation}
                  className="px-5 py-2 rounded-xl bg-burgundy text-gold font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {savingCampaign && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {campaignForm.id ? 'Update Campaign' : 'Create Campaign'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== ASSIGN MANUAL PERSONALIZED OFFER MODAL ===================== */}
      {offerModalOpen && (
        <div className="fixed inset-0 z-50 bg-burgundy/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-gold-light max-w-xl w-full my-auto overflow-hidden shadow-2xl">
            <div className="bg-burgundy text-white px-6 py-4 flex items-center justify-between">
              <h3 className="text-lg font-serif font-bold">Assign Personalized Checkout Offer</h3>
              <button
                type="button"
                onClick={() => setOfferModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateManualOffer} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-stone-700 mb-1">Select Customer *</label>
                <select
                  required
                  value={offerForm.customer_id}
                  onChange={(e) => setOfferForm({ ...offerForm, customer_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-gold-light"
                >
                  <option value="">Choose a registered customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName || c.email} ({c.phone || c.email})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">Occasion Label</label>
                <input
                  type="text"
                  required
                  value={offerForm.occasion_name}
                  onChange={(e) => setOfferForm({ ...offerForm, occasion_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-gold-light"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Discount Type</label>
                  <select
                    value={offerForm.internal_discount_type}
                    onChange={(e) =>
                      setOfferForm({
                        ...offerForm,
                        internal_discount_type: e.target.value as 'percentage' | 'fixed',
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-gold-light"
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed Amount (₹)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Value *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={offerForm.internal_discount_value}
                    onChange={(e) =>
                      setOfferForm({ ...offerForm, internal_discount_value: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-gold-light"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Min Order (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={offerForm.min_order_amount}
                    onChange={(e) => setOfferForm({ ...offerForm, min_order_amount: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-gold-light"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Max Cap (₹)</label>
                  <input
                    type="number"
                    min={1}
                    placeholder="Optional"
                    value={offerForm.max_discount_amount}
                    onChange={(e) =>
                      setOfferForm({ ...offerForm, max_discount_amount: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-gold-light"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Validity (Days)</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={offerForm.validity_days}
                    onChange={(e) => setOfferForm({ ...offerForm, validity_days: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-gold-light"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">Max Redemptions</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={offerForm.max_redemptions}
                    onChange={(e) => setOfferForm({ ...offerForm, max_redemptions: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-gold-light"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">
                  Eligible Categories (Leave empty for store-wide)
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {CATEGORIES.map((cat) => {
                    const selected = offerForm.eligible_category_slugs.includes(cat.slug);
                    return (
                      <button
                        key={cat.slug}
                        type="button"
                        onClick={() =>
                          setOfferForm((prev) => ({
                            ...prev,
                            eligible_category_slugs: selected
                              ? prev.eligible_category_slugs.filter((s) => s !== cat.slug)
                              : [...prev.eligible_category_slugs, cat.slug],
                          }))
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                          selected
                            ? 'bg-burgundy text-gold border-burgundy'
                            : 'bg-cream-dark text-stone-700 border-gold-light'
                        }`}
                      >
                        {cat.name}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOfferModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-cream-dark text-burgundy font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingOffer}
                  className="px-5 py-2 rounded-xl bg-burgundy text-gold font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {savingOffer && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Assign Offer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
