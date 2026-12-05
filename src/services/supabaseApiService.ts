import { auth } from '../lib/firebase';
import { getSupabaseClient, getSupabaseProjectUrl } from '../lib/supabase';
import {
  AppointmentStatus,
  BookingAppointment,
  BookingAppointmentInput,
  Product,
} from '../types/store';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^[+\d][\d\s\-()]{6,24}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const BOOKING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateBookingCode(): string {
  const length = 6;
  let suffix = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      suffix += BOOKING_CODE_ALPHABET[bytes[i] % BOOKING_CODE_ALPHABET.length];
    }
  } else {
    for (let i = 0; i < length; i++) {
      suffix += BOOKING_CODE_ALPHABET[Math.floor(Math.random() * BOOKING_CODE_ALPHABET.length)];
    }
  }
  return `GG-${suffix}`;
}

export function validateBookingAppointmentInput(input: BookingAppointmentInput): string | null {
  const customerName = (input.customerName || '').trim();
  const customerEmail = (input.customerEmail || '').trim().toLowerCase();
  const customerPhone = (input.customerPhone || '').trim();
  const appointmentType = (input.appointmentType || '').trim();
  const preferredDate = (input.preferredDate || '').trim();
  const preferredTime = (input.preferredTime || '').trim();

  if (customerName.length < 2 || customerName.length > 120) {
    return 'Please enter your full name (at least 2 characters).';
  }
  if (!EMAIL_REGEX.test(customerEmail) || customerEmail.length < 5 || customerEmail.length > 180) {
    return 'Please enter a valid email address.';
  }
  if (customerPhone.length < 7 || customerPhone.length > 30 || !PHONE_REGEX.test(customerPhone)) {
    return 'Please enter a valid phone or WhatsApp number (at least 7 digits).';
  }
  if (appointmentType.length < 2 || appointmentType.length > 100) {
    return 'Please select an appointment type.';
  }
  if (!ISO_DATE_REGEX.test(preferredDate) || Number.isNaN(Date.parse(`${preferredDate}T00:00:00Z`))) {
    return 'Please select a valid preferred date (YYYY-MM-DD).';
  }
  if (preferredTime.length < 2 || preferredTime.length > 40) {
    return 'Please select a preferred time slot.';
  }
  return null;
}

async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Admin sign-in is required for this action.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function parseApiJson<T>(res: Response): Promise<T> {
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : `Request failed with status ${res.status}.`;
    throw new Error(message);
  }
  return payload as T;
}

export async function createBookingAppointment(
  input: BookingAppointmentInput
): Promise<BookingAppointment> {
  const validationError = validateBookingAppointmentInput(input);
  if (validationError) {
    throw new Error(validationError);
  }

  const bookingCode = generateBookingCode();
  const customerName = input.customerName.trim().slice(0, 120);
  const customerEmail = input.customerEmail.trim().toLowerCase().slice(0, 180);
  const customerPhone = input.customerPhone.trim().slice(0, 30);
  const appointmentType = input.appointmentType.trim().slice(0, 100);
  const preferredDate = input.preferredDate.trim();
  const preferredTime = input.preferredTime.trim().slice(0, 40);
  const occasion = (input.occasion || '').trim().slice(0, 100);
  const estimatedBudget = (input.estimatedBudget || '').trim().slice(0, 60);
  const notes = (input.notes || '').trim().slice(0, 1500);

  const client = await getSupabaseClient();

  // Do NOT chain .select() after .insert() — public visitors have INSERT-only permission.
  const { error } = await client.from('booking_appointments').insert({
    booking_code: bookingCode,
    customer_name: customerName,
    customer_email: customerEmail,
    customer_phone: customerPhone,
    appointment_type: appointmentType,
    preferred_date: preferredDate,
    preferred_time: preferredTime,
    occasion,
    estimated_budget: estimatedBudget,
    notes,
    status: 'pending',
    user_id: null,
  });

  if (error) {
    console.warn('[Supabase] booking_appointments insert failed:', {
      url: getSupabaseProjectUrl(),
      error,
    });
    const msg = (error.message || '').toLowerCase();
    if (error.code === '42501' || msg.includes('permission denied') || msg.includes('row-level security')) {
      throw new Error(
        'Could not save your appointment due to Supabase table permissions. Ensure GRANT INSERT ON public.booking_appointments TO anon, authenticated; and the insert RLS policy are applied.'
      );
    }
    throw new Error(error.message || 'Unable to book appointment right now. Please try again.');
  }

  const now = new Date().toISOString();
  return {
    id: bookingCode,
    bookingCode,
    customerName,
    customerEmail,
    customerPhone,
    appointmentType,
    preferredDate,
    preferredTime,
    occasion,
    estimatedBudget,
    notes,
    status: 'pending',
    userId: null,
    createdAt: now,
    updatedAt: now,
  };
}

interface SupabaseAppointmentRow {
  id: string;
  booking_code: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  appointment_type: string;
  preferred_date: string;
  preferred_time: string;
  occasion?: string | null;
  estimated_budget?: string | null;
  notes?: string | null;
  status?: string | null;
  user_id?: string | null;
  created_at: string;
  updated_at?: string | null;
}

const VALID_APPOINTMENT_STATUSES = new Set<AppointmentStatus>([
  'pending',
  'confirmed',
  'completed',
  'cancelled',
]);

function mapSupabaseAppointmentRow(row: SupabaseAppointmentRow): BookingAppointment {
  const rawStatus = String(row.status || 'pending') as AppointmentStatus;
  return {
    id: String(row.id),
    bookingCode: String(row.booking_code || ''),
    customerName: String(row.customer_name || ''),
    customerEmail: String(row.customer_email || ''),
    customerPhone: String(row.customer_phone || ''),
    appointmentType: String(row.appointment_type || ''),
    preferredDate: String(row.preferred_date || ''),
    preferredTime: String(row.preferred_time || ''),
    occasion: String(row.occasion || ''),
    estimatedBudget: String(row.estimated_budget || ''),
    notes: String(row.notes || ''),
    status: VALID_APPOINTMENT_STATUSES.has(rawStatus) ? rawStatus : 'pending',
    userId: row.user_id ?? null,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

function formatSupabaseAppointmentError(
  error: { code?: string; message?: string } | null | undefined,
  action: string
): Error {
  const msg = error?.message || `Failed to ${action} in Supabase.`;
  const lower = msg.toLowerCase();
  if (error?.code === '42501' || lower.includes('permission denied') || lower.includes('row-level security')) {
    return new Error(
      `Supabase blocked this action (${action}) on booking_appointments. Make sure your signed-in admin account has SELECT/UPDATE/DELETE privileges and RLS policy on public.booking_appointments. (${msg})`
    );
  }
  return new Error(`Supabase error (${action}): ${msg}`);
}

export async function fetchAdminAppointments(): Promise<BookingAppointment[]> {
  const client = await getSupabaseClient();
  const { data, error } = await client
    .from('booking_appointments')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    console.warn('[Supabase Admin] Fetch booking_appointments failed:', {
      url: getSupabaseProjectUrl(),
      error,
    });
    throw formatSupabaseAppointmentError(error, 'load appointments');
  }

  return ((data || []) as SupabaseAppointmentRow[]).map(mapSupabaseAppointmentRow);
}

export async function updateAdminAppointmentStatus(
  id: string,
  status: AppointmentStatus,
  notes?: string
): Promise<BookingAppointment> {
  const client = await getSupabaseClient();
  const updates: Record<string, unknown> = {
    status,
    updated_at: new Date().toISOString(),
  };
  if (notes !== undefined) {
    updates.notes = notes.trim().slice(0, 1500);
  }

  const { data, error } = await client
    .from('booking_appointments')
    .update(updates)
    .eq('id', id)
    .select('*')
    .maybeSingle();

  if (error) {
    console.warn('[Supabase Admin] Update booking_appointments failed:', {
      url: getSupabaseProjectUrl(),
      id,
      error,
    });
    throw formatSupabaseAppointmentError(error, 'update appointment');
  }

  if (!data) {
    throw new Error(
      'Appointment was not updated in Supabase. Verify your admin session has UPDATE permission on public.booking_appointments.'
    );
  }

  return mapSupabaseAppointmentRow(data as SupabaseAppointmentRow);
}

export async function deleteAdminAppointment(id: string): Promise<void> {
  const client = await getSupabaseClient();
  const { data, error } = await client
    .from('booking_appointments')
    .delete()
    .eq('id', id)
    .select('id');

  if (error) {
    console.warn('[Supabase Admin] Delete booking_appointments failed:', {
      url: getSupabaseProjectUrl(),
      id,
      error,
    });
    throw formatSupabaseAppointmentError(error, 'delete appointment');
  }

  if (!data || data.length === 0) {
    throw new Error(
      'Appointment was not deleted in Supabase. Verify your admin session has DELETE permission on public.booking_appointments.'
    );
  }
}

export async function upsertProductToSupabase(product: Product): Promise<void> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/supabase/products', {
    method: 'POST',
    headers,
    body: JSON.stringify({ product }),
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function syncProductsToSupabase(products: Product[]): Promise<{ synced: number }> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/supabase/products/bulk', {
    method: 'POST',
    headers,
    body: JSON.stringify({ products }),
  });
  return parseApiJson<{ synced: number }>(res);
}

async function getUserAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export interface SupabaseCategoryRow {
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  description: string;
  image_url: string;
  display_order: number;
  is_active: boolean;
}

export interface StorePaymentSettingsRow {
  id: string;
  payee_name: string;
  primary_upi_id: string;
  secondary_upi_id: string;
  secondary_payee_name: string;
  qr_image_url: string;
  instructions: string;
  enable_upi: boolean;
  enable_cod: boolean;
  updated_at?: string;
}

export interface SecureCheckoutItemInput {
  productId: string;
  quantity: number;
  giftWrap?: boolean;
  giftMessage?: string;
}

export interface SecureCheckoutInput {
  customerName: string;
  customerEmail?: string;
  customerPhone: string;
  shippingAddress: string;
  shippingCity: string;
  shippingState?: string;
  shippingPincode: string;
  paymentMethod: 'COD' | 'UPI';
  items: SecureCheckoutItemInput[];
  pointsToRedeem?: number;
  orderNotes?: string;
  upiTarget?: 'primary' | 'alternate';
  utrNumber?: string;
  paymentProofUrl?: string;
}

export interface SecureCheckoutOrderResponse {
  orderId: string;
  orderNumber: string;
  paymentId: string;
  subtotalAmount: number;
  discountAmount: number;
  shippingCharge: number;
  totalAmount: number;
  pointsRedeemed: number;
  pointsEarned: number;
  paymentMethod: 'COD' | 'UPI';
  paymentStatus: string;
  orderStatus: string;
  items: Array<{
    productId: string;
    productName: string;
    productSku: string;
    productImage: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
}

export async function deleteProductFromSupabase(id: string): Promise<void> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch(`/api/admin/supabase/products/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function fetchSupabaseCategories(): Promise<SupabaseCategoryRow[]> {
  const res = await fetch('/api/categories', { method: 'GET' });
  const data = await parseApiJson<{ categories: SupabaseCategoryRow[] }>(res);
  return Array.isArray(data.categories) ? data.categories : [];
}

export async function fetchStorePaymentSettings(): Promise<StorePaymentSettingsRow> {
  const res = await fetch('/api/payment-settings', { method: 'GET' });
  const data = await parseApiJson<{ settings: StorePaymentSettingsRow }>(res);
  return data.settings;
}

export async function updateAdminPaymentSettings(input: {
  payeeName: string;
  primaryUpiId: string;
  secondaryUpiId?: string;
  secondaryPayeeName?: string;
  qrImageUrl?: string;
  instructions?: string;
  enableUpi: boolean;
  enableCod: boolean;
}): Promise<StorePaymentSettingsRow> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/payment-settings', {
    method: 'PUT',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseApiJson<{ settings: StorePaymentSettingsRow }>(res);
  return data.settings;
}

export async function placeSecureOrder(
  input: SecureCheckoutInput
): Promise<SecureCheckoutOrderResponse> {
  const headers = await getUserAuthHeaders();
  const res = await fetch('/api/orders', {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseApiJson<{ order: SecureCheckoutOrderResponse }>(res);
  return data.order;
}

export async function fetchMyOrders(): Promise<Array<Record<string, unknown>>> {
  const headers = await getUserAuthHeaders();
  const res = await fetch('/api/orders/my', {
    method: 'GET',
    headers,
  });
  const data = await parseApiJson<{ orders: Array<Record<string, unknown>> }>(res);
  return Array.isArray(data.orders) ? data.orders : [];
}

export async function trackOrderByNumber(
  orderNumber: string
): Promise<Record<string, unknown>> {
  const headers = await getUserAuthHeaders();
  const res = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/track`, {
    method: 'GET',
    headers,
  });
  const data = await parseApiJson<{ order: Record<string, unknown> }>(res);
  return data.order;
}

export async function fetchAdminOrders(): Promise<Array<Record<string, unknown>>> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/orders', {
    method: 'GET',
    headers,
  });
  const data = await parseApiJson<{ orders: Array<Record<string, unknown>> }>(res);
  return Array.isArray(data.orders) ? data.orders : [];
}

export async function updateAdminOrderStatus(
  orderId: string,
  input: {
    orderStatus:
      | 'pending'
      | 'confirmed'
      | 'packed'
      | 'shipped'
      | 'out_for_delivery'
      | 'delivered'
      | 'cancelled';
    courierName?: string;
    trackingNumber?: string;
    estimatedDeliveryDate?: string;
    note?: string;
    location?: string;
  }
): Promise<Record<string, unknown>> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseApiJson<{ order: Record<string, unknown> }>(res);
  return data.order;
}

export async function verifyAdminPayment(
  paymentId: string,
  input: {
    paymentStatus: 'paid' | 'rejected' | 'failed' | 'refunded';
    adminNote?: string;
    codCollectedAmount?: number;
  }
): Promise<Record<string, unknown>> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch(`/api/admin/payments/${encodeURIComponent(paymentId)}/verify`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseApiJson<{ result: Record<string, unknown> }>(res);
  return data.result;
}
