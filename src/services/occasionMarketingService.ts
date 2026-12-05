import { auth } from '../lib/firebase';
import { getSupabaseClient } from '../lib/supabase';
import type {
  AdminPersonalizedOfferItem,
  CampaignSettingsRecord,
  CheckoutOfferQuote,
  CustomerProfileApiResponse,
  CustomerSpecialDate,
  MarketingCustomerRow,
  MarketingOverviewMetrics,
  OccasionCalendarItem,
  OccasionCampaignItem,
  WhatsAppConfigStatus,
  WhatsAppLogRecord,
} from '../types/marketing';

async function getCustomerBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to continue.');
  return user.getIdToken();
}

async function getAdminBearerToken(): Promise<string> {
  // Prefer Supabase Admin session JWT (primary /admin auth), fall back to Firebase Admin ID token
  try {
    const sb = await getSupabaseClient();
    const { data } = await sb.auth.getSession();
    if (data.session?.access_token) {
      return data.session.access_token;
    }
  } catch {
    // ignore and try Firebase token
  }
  if (auth.currentUser) {
    return auth.currentUser.getIdToken();
  }
  throw new Error('Admin session expired. Please sign in to the Admin Panel again.');
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

// ============================================================================
// CUSTOMER PROFILE & CHECKOUT DISCOUNT APIs
// ============================================================================
export async function fetchCustomerOccasionProfile(): Promise<CustomerProfileApiResponse> {
  const token = await getCustomerBearerToken();
  const res = await fetch('/api/customer/profile', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<CustomerProfileApiResponse>(res);
}

export async function saveCustomerOccasionProfile(payload: {
  fullName: string;
  phone: string;
  email?: string;
  dateOfBirth: string;
  weddingAnniversary?: string;
  partnerBirthday?: string;
  preferredGiftCategories?: string[];
  whatsappMarketingConsent: boolean;
  consentSource?: string;
  specialDates?: CustomerSpecialDate[];
}): Promise<CustomerProfileApiResponse> {
  const token = await getCustomerBearerToken();
  const res = await fetch('/api/customer/profile', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<CustomerProfileApiResponse>(res);
}

export async function optOutWhatsAppMarketing(): Promise<{ ok: boolean }> {
  const token = await getCustomerBearerToken();
  const res = await fetch('/api/customer/marketing-opt-out', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function evaluateCheckoutOffer(
  items: Array<{ id: string; quantity: number }>
): Promise<CheckoutOfferQuote> {
  const token = await getCustomerBearerToken();
  const res = await fetch('/api/checkout/evaluate-offer', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ items }),
  });
  return parseJsonOrThrow<CheckoutOfferQuote>(res);
}

export async function reserveCheckoutOffer(payload: {
  offerToken: string;
  orderId: string;
  items: Array<{ id: string; quantity: number }>;
}): Promise<{ ok: boolean; discountAmount: number; primaryOfferId: string }> {
  const token = await getCustomerBearerToken();
  const res = await fetch('/api/checkout/reserve-offer', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function releaseCheckoutOffer(
  orderId: string,
  reason: 'payment_failed' | 'payment_cancelled' = 'payment_cancelled'
): Promise<void> {
  try {
    const token = await getCustomerBearerToken();
    await fetch('/api/checkout/release-offer', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ orderId, reason }),
    });
  } catch {
    // non-fatal cleanup
  }
}

// ============================================================================
// ADMIN SMART OCCASION MARKETING APIs
// ============================================================================
export async function syncOrderOfferStatus(
  orderId: string,
  action: 'finalize' | 'release'
): Promise<void> {
  const token = await getAdminBearerToken();
  const res = await fetch(`/api/admin/marketing/orders/${encodeURIComponent(orderId)}/offer-status`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action }),
  });
  await parseJsonOrThrow(res);
}

export async function fetchMarketingOverview(): Promise<{
  schemaReady: boolean;
  migrationFile?: string;
  istDate: string;
  whatsappConfig: WhatsAppConfigStatus;
  settings?: CampaignSettingsRecord | null;
  metrics?: MarketingOverviewMetrics;
  recentLogs?: WhatsAppLogRecord[];
}> {
  const token = await getAdminBearerToken();
  const res = await fetch('/api/admin/marketing/overview', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow(res);
}

export async function fetchOccasions(): Promise<{
  occasions: OccasionCalendarItem[];
  istDate: string;
}> {
  const token = await getAdminBearerToken();
  const res = await fetch('/api/admin/marketing/occasions', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow(res);
}

export async function createOccasion(payload: {
  name: string;
  category: 'personal' | 'festival' | 'gifting';
  recurrence_type: string;
  occasion_date?: string | null;
  description?: string;
}): Promise<{ occasion: OccasionCalendarItem }> {
  const token = await getAdminBearerToken();
  const res = await fetch('/api/admin/marketing/occasions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function updateOccasion(
  id: string,
  patch: Partial<{ name: string; occasion_date: string | null; description: string; is_active: boolean }>
): Promise<{ occasion: OccasionCalendarItem }> {
  const token = await getAdminBearerToken();
  const res = await fetch(`/api/admin/marketing/occasions/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow(res);
}

export async function fetchCampaigns(): Promise<{ campaigns: OccasionCampaignItem[] }> {
  const token = await getAdminBearerToken();
  const res = await fetch('/api/admin/marketing/campaigns', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow(res);
}

export async function createCampaign(payload: Record<string, unknown>): Promise<{ campaign: OccasionCampaignItem }> {
  const token = await getAdminBearerToken();
  const res = await fetch('/api/admin/marketing/campaigns', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function updateCampaign(
  id: string,
  payload: Record<string, unknown>
): Promise<{ campaign: OccasionCampaignItem }> {
  const token = await getAdminBearerToken();
  const res = await fetch(`/api/admin/marketing/campaigns/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function updateCampaignStatus(
  id: string,
  status: OccasionCampaignItem['status']
): Promise<{ campaign: OccasionCampaignItem }> {
  const token = await getAdminBearerToken();
  const res = await fetch(`/api/admin/marketing/campaigns/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ status }),
  });
  return parseJsonOrThrow(res);
}

export async function deleteCampaign(id: string): Promise<void> {
  const token = await getAdminBearerToken();
  const res = await fetch(`/api/admin/marketing/campaigns/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  await parseJsonOrThrow(res);
}

export async function fetchOffers(): Promise<{ offers: AdminPersonalizedOfferItem[] }> {
  const token = await getAdminBearerToken();
  const res = await fetch('/api/admin/marketing/offers', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow(res);
}

export async function createOffer(payload: Record<string, unknown>): Promise<{ offer: AdminPersonalizedOfferItem }> {
  const token = await getAdminBearerToken();
  const res = await fetch('/api/admin/marketing/offers', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function revokeOffer(id: string): Promise<void> {
  const token = await getAdminBearerToken();
  const res = await fetch(`/api/admin/marketing/offers/${encodeURIComponent(id)}/revoke`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}` },
  });
  await parseJsonOrThrow(res);
}

export async function fetchMarketingCustomers(params: {
  search?: string;
  segment?: string;
  consent?: string;
}): Promise<{ customers: MarketingCustomerRow[] }> {
  const token = await getAdminBearerToken();
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.segment && params.segment !== 'all') qs.set('segment', params.segment);
  if (params.consent && params.consent !== 'all') qs.set('consent', params.consent);
  const res = await fetch(`/api/admin/marketing/customers?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow(res);
}

export async function downloadMarketingCustomersCsv(params: {
  search?: string;
  segment?: string;
  consent?: string;
}): Promise<void> {
  const token = await getAdminBearerToken();
  const qs = new URLSearchParams({ format: 'csv' });
  if (params.search) qs.set('search', params.search);
  if (params.segment && params.segment !== 'all') qs.set('segment', params.segment);
  if (params.consent && params.consent !== 'all') qs.set('consent', params.consent);
  const res = await fetch(`/api/admin/marketing/customers?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'CSV export failed' }));
    throw new Error(err.error || 'CSV export failed');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gift-gallery-customer-occasions-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function updateMarketingSettings(
  payload: Partial<CampaignSettingsRecord>
): Promise<{ settings: CampaignSettingsRecord }> {
  const token = await getAdminBearerToken();
  const res = await fetch('/api/admin/marketing/settings', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function triggerDailyMarketingRun(): Promise<{
  ok: boolean;
  summary: Record<string, unknown>;
}> {
  const token = await getAdminBearerToken();
  const res = await fetch('/api/admin/marketing/run-daily', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow(res);
}
