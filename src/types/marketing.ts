export interface CustomerSpecialDate {
  id?: string;
  label: string;
  relation: string;
  occasionType:
    | 'birthday'
    | 'anniversary'
    | 'wedding'
    | 'graduation'
    | 'housewarming'
    | 'baby_shower'
    | 'custom';
  occasionDate: string; // YYYY-MM-DD
  notes?: string;
}

export interface CustomerOccasionProfile {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  dateOfBirth: string; // YYYY-MM-DD
  weddingAnniversary: string;
  partnerBirthday: string;
  preferredGiftCategories: string[];
  whatsappMarketingConsent: boolean;
  whatsappConsentAt?: string | null;
  marketingOptOutAt?: string | null;
  profileCompletedAt?: string | null;
}

export interface CustomerProfileApiResponse {
  schemaReady: boolean;
  migrationFile?: string;
  profileComplete?: boolean;
  profile: CustomerOccasionProfile | null;
  specialDates: CustomerSpecialDate[];
}

export interface CheckoutOfferQuote {
  applied: boolean;
  badgeText: string;
  occasionLabel?: string | null;
  cartSubtotal: number;
  discountAmount: number;
  finalPayableAmount: number;
  primaryOfferId?: string | null;
  offerToken?: string;
}

export interface WhatsAppConfigStatus {
  configured: boolean;
  hasAccessToken: boolean;
  hasPhoneNumberId: boolean;
  hasWabaId: boolean;
  hasWebhookVerifyToken: boolean;
  hasAppSecret: boolean;
  apiVersion: string;
}

export interface MarketingOverviewMetrics {
  totalCustomers: number;
  totalCustomersWithDob: number;
  totalMarketingOptIn: number;
  upcomingBirthdaysToday: number;
  upcomingBirthdays7d: number;
  upcomingBirthdays30d: number;
  upcomingAnniversaries30d: number;
  upcomingFestivals30d: number;
  activeCampaignsCount: number;
  scheduledCampaignsCount: number;
  messagesSentTotal: number;
  messagesDeliveredTotal: number;
  messagesFailedTotal: number;
  activeOffersCount: number;
  offersRedeemedCount: number;
  revenueGeneratedFromCampaigns: number;
  totalDiscountValueGiven: number;
  conversionRatePct: number;
}

export interface CampaignSettingsRecord {
  id: number;
  timezone: string;
  daily_run_hour_ist: number;
  max_messages_per_customer_per_week: number;
  default_priority_mode: 'highest_discount' | 'explicit_priority' | 'soonest_expiry';
  stacking_enabled_globally: boolean;
  whatsapp_automation_enabled: boolean;
  last_daily_run_at?: string | null;
  last_daily_run_summary?: Record<string, unknown> | null;
}

export interface WhatsAppLogRecord {
  id: string;
  customer_id?: string | null;
  campaign_id?: string | null;
  phone_e164: string;
  template_name: string;
  occasion_date: string;
  reminder_offset_days: number;
  meta_message_id?: string | null;
  status: string;
  error_message?: string | null;
  sent_at?: string | null;
  delivered_at?: string | null;
  created_at: string;
}

export interface OccasionCalendarItem {
  id: string;
  slug: string;
  name: string;
  category: 'personal' | 'festival' | 'gifting';
  recurrence_type: 'fixed_annual' | 'lunar_configurable' | 'personal_field' | 'custom_date' | 'seasonal';
  month: number | null;
  day: number | null;
  occasion_date: string | null;
  year: number | null;
  personal_field: string | null;
  default_advance_days: number[];
  description: string;
  is_active: boolean;
  days_until?: number | null;
}

export interface OccasionCampaignItem {
  id: string;
  name: string;
  occasion_id: string | null;
  occasion?: { id: string; name: string; slug: string; category: string } | null;
  target_segment: string;
  status: 'draft' | 'scheduled' | 'active' | 'paused' | 'completed';
  whatsapp_template_name: string;
  whatsapp_template_language: string;
  message_preview: string;
  advance_days: number[];
  schedule_start_date: string | null;
  schedule_end_date: string | null;
  internal_discount_type: 'percentage' | 'fixed';
  internal_discount_value: number;
  min_order_amount: number;
  max_discount_amount: number | null;
  eligible_category_slugs: string[];
  eligible_product_ids: string[];
  offer_validity_days: number;
  max_redemptions_per_customer: number;
  allow_stacking: boolean;
  priority: number;
  created_at: string;
  stats?: {
    sent: number;
    delivered: number;
    failed: number;
    offersCreated: number;
    redemptions: number;
  };
}

export interface AdminPersonalizedOfferItem {
  id: string;
  offer_code: string;
  customer_id: string;
  customer?: { id: string; full_name: string; email: string; phone: string } | null;
  occasion_name: string;
  occasion_year: number;
  internal_discount_type: 'percentage' | 'fixed';
  internal_discount_value: number;
  min_order_amount: number;
  max_discount_amount: number | null;
  eligible_category_slugs: string[];
  eligible_product_ids: string[];
  allow_stacking: boolean;
  priority: number;
  valid_from: string;
  valid_until: string;
  max_redemptions: number;
  redemption_count: number;
  status: 'active' | 'redeemed' | 'expired' | 'revoked';
  created_at: string;
}

export interface MarketingCustomerRow {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  dateOfBirth: string;
  weddingAnniversary: string;
  partnerBirthday: string;
  preferredGiftCategories: string[];
  savedOccasions: Array<{ label: string; occasion_date: string }>;
  whatsappMarketingConsent: boolean;
  lastCampaignSentAt: string | null;
  lastPurchaseAt: string | null;
  totalOrders: number;
  totalSpend: number;
  segments: string[];
}
