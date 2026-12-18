import { auth, isVerifiedAdminUser } from '../lib/firebase';
import { getSupabaseClient } from '../lib/supabase';
import {
  AppointmentStatus,
  BookingAppointment,
  BookingAppointmentInput,
  Order,
  OrderStatus,
  OrderStatusHistoryItem,
  PaymentMethodType,
  PaymentVerificationStatus,
  Product,
} from '../types/store';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^[+\d][\d\s\-()]{6,24}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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

export async function getAdminBearerToken(): Promise<string> {
  const fbUser = auth.currentUser;
  if (fbUser && isVerifiedAdminUser(fbUser)) {
    return fbUser.getIdToken();
  }

  try {
    const client = await getSupabaseClient();
    const { data } = await client.auth.getSession();
    if (data.session?.access_token) {
      return data.session.access_token;
    }
  } catch {
    // Ignore client lookup error and fall through to auth error
  }

  throw new Error('Authorized administrator sign-in is required for this action.');
}

async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const token = await getAdminBearerToken();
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

  const res = await fetch('/api/appointments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      customerName: input.customerName.trim().slice(0, 120),
      customerEmail: input.customerEmail.trim().toLowerCase().slice(0, 180),
      customerPhone: input.customerPhone.trim().slice(0, 30),
      appointmentType: input.appointmentType.trim().slice(0, 100),
      preferredDate: input.preferredDate.trim(),
      preferredTime: input.preferredTime.trim().slice(0, 40),
      occasion: (input.occasion || '').trim().slice(0, 100),
      estimatedBudget: (input.estimatedBudget || '').trim().slice(0, 60),
      notes: (input.notes || '').trim().slice(0, 1500),
    }),
  });

  const payload = await parseApiJson<{ appointment: BookingAppointment }>(res);
  return payload.appointment;
}

export async function fetchAdminAppointments(): Promise<BookingAppointment[]> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/appointments', { method: 'GET', headers });
  const payload = await parseApiJson<{ appointments: BookingAppointment[] }>(res);
  return Array.isArray(payload.appointments) ? payload.appointments : [];
}

export async function updateAdminAppointmentStatus(
  id: string,
  status: AppointmentStatus,
  notes?: string
): Promise<BookingAppointment> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch(`/api/admin/appointments/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status, ...(notes !== undefined ? { notes } : {}) }),
  });
  const payload = await parseApiJson<{ appointment: BookingAppointment }>(res);
  return payload.appointment;
}

export async function deleteAdminAppointment(id: string): Promise<void> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch(`/api/admin/appointments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  await parseApiJson<{ ok: boolean }>(res);
}

export async function syncAdminCategories(
  categories: Array<{
    name: string;
    slug: string;
    description?: string;
    image_url?: string;
    display_order?: number;
    is_active?: boolean;
  }>
): Promise<{ synced: number }> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/categories/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({ categories }),
  });
  return parseApiJson<{ synced: number }>(res);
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
  if (user) {
    const token = await user.getIdToken();
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  }

  try {
    const client = await getSupabaseClient();
    const { data } = await client.auth.getSession();
    if (data.session?.access_token) {
      return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data.session.access_token}`,
      };
    }
  } catch {
    // Fall through to sign-in required error
  }

  throw new Error('Please sign in to continue.');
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

export interface CustomerProfileSummary {
  loyaltyPoints: number;
  lifetimePointsEarned: number;
  fullName: string;
  phone: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
}

export async function fetchCustomerProfile(): Promise<CustomerProfileSummary> {
  const headers = await getUserAuthHeaders();
  const res = await fetch('/api/customers/me', { method: 'GET', headers });
  const data = await parseApiJson<{ customer: CustomerProfileSummary }>(res);
  return data.customer;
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

function normalizeSupabaseOrderStatus(rawStatus: unknown): OrderStatus {
  const val = String(rawStatus || 'pending').toLowerCase();
  if (
    val === 'confirmed' ||
    val === 'packed' ||
    val === 'shipped' ||
    val === 'out_for_delivery' ||
    val === 'delivered' ||
    val === 'cancelled'
  ) {
    return val;
  }
  return 'pending';
}

function normalizeSupabasePaymentStatus(rawStatus: unknown): PaymentVerificationStatus {
  const val = String(rawStatus || 'pending').toLowerCase();
  if (
    val === 'paid' ||
    val === 'rejected' ||
    val === 'failed' ||
    val === 'pending_verification' ||
    val === 'refunded'
  ) {
    return val;
  }
  return 'pending';
}

export function mapSupabaseOrderRow(raw: Record<string, unknown>): Order {
  const payments = Array.isArray(raw.payments)
    ? [...(raw.payments as Array<Record<string, unknown>>)].sort(
        (a, b) =>
          new Date(String(b.created_at || 0)).getTime() -
          new Date(String(a.created_at || 0)).getTime()
      )
    : [];
  const latestPayment = payments[0];

  const rawItems = Array.isArray(raw.order_items)
    ? (raw.order_items as Array<Record<string, unknown>>)
    : [];

  const rawHistory = Array.isArray(raw.order_status_history)
    ? [...(raw.order_status_history as Array<Record<string, unknown>>)].sort(
        (a, b) =>
          new Date(String(a.created_at || 0)).getTime() -
          new Date(String(b.created_at || 0)).getTime()
      )
    : [];

  const statusHistory: OrderStatusHistoryItem[] = rawHistory.map((h) => ({
    id: String(h.id || ''),
    previousStatus: h.previous_status ? String(h.previous_status) : null,
    newStatus: normalizeSupabaseOrderStatus(h.new_status),
    note: String(h.note || ''),
    courierName: String(h.courier_name || ''),
    trackingNumber: String(h.tracking_number || ''),
    location: String(h.location || ''),
    changedBy: String(h.changed_by || ''),
    changedByRole:
      h.changed_by_role === 'admin' || h.changed_by_role === 'customer'
        ? h.changed_by_role
        : 'system',
    createdAt: String(h.created_at || new Date().toISOString()),
  }));

  const rawMethod = String(raw.payment_method || 'COD').toUpperCase();
  const paymentMethod: PaymentMethodType = rawMethod === 'UPI' ? 'UPI' : 'COD';

  const subtotalAmount = Number(raw.subtotal_amount ?? 0) || 0;
  const discountAmount = Number(raw.discount_amount ?? 0) || 0;
  const totalAmount = Number(raw.total_amount ?? subtotalAmount) || 0;

  return {
    id: String(raw.id || ''),
    orderNumber: String(raw.order_number || ''),
    paymentId: latestPayment?.id ? String(latestPayment.id) : undefined,
    source: 'supabase',
    userId: String(raw.external_user_id || raw.auth_user_id || raw.customer_id || ''),
    userEmail: String(raw.customer_email || ''),
    items: rawItems.map((it) => ({
      id: String(it.product_id || ''),
      name: String(it.product_name || 'Gift Item'),
      sku: String(it.product_sku || ''),
      skuNormalized: String(it.product_sku || '').toUpperCase(),
      description: '',
      price: Number(it.unit_price) || 0,
      category: '',
      categorySlug: '',
      image: String(it.product_image || ''),
      images: it.product_image ? [String(it.product_image)] : [],
      rating: 5,
      reviewCount: 0,
      stock: 0,
      status: 'active',
      quantity: Math.max(1, Number(it.quantity) || 1),
      giftWrap: Boolean(it.gift_wrap),
      giftMessage: String(it.gift_message || ''),
    })),
    subtotal: totalAmount,
    originalSubtotal: subtotalAmount,
    shippingCharge: Number(raw.shipping_charge ?? 0) || 0,
    pointsRedeemed: Number(raw.points_redeemed ?? 0) || 0,
    pointsDiscount: discountAmount,
    pointsEarned: Number(raw.points_earned ?? 0) || 0,
    loyaltyProcessed: Boolean(raw.loyalty_awarded),
    shipping: {
      fullName: String(raw.customer_name || ''),
      address: String(raw.shipping_address || ''),
      city: String(raw.shipping_city || ''),
      zipCode: String(raw.shipping_pincode || ''),
      phone: String(raw.customer_phone || ''),
      email: String(raw.customer_email || ''),
    },
    shippingState: String(raw.shipping_state || ''),
    paymentMethod,
    paidTo:
      latestPayment?.upi_target === 'alternate'
        ? 'alternate'
        : latestPayment?.upi_target === 'primary'
          ? 'primary'
          : undefined,
    upiIdPaidTo: latestPayment?.upi_id_paid_to ? String(latestPayment.upi_id_paid_to) : undefined,
    paymentStatus: normalizeSupabasePaymentStatus(
      latestPayment?.payment_status || raw.payment_status
    ),
    codCollectedAmount:
      latestPayment?.cod_collected_amount !== null &&
      latestPayment?.cod_collected_amount !== undefined
        ? Number(latestPayment.cod_collected_amount)
        : undefined,
    utrNumber: latestPayment?.utr_number ? String(latestPayment.utr_number) : undefined,
    paymentScreenshotUrl: latestPayment?.payment_proof_url
      ? String(latestPayment.payment_proof_url)
      : undefined,
    adminPaymentNote: latestPayment?.admin_note ? String(latestPayment.admin_note) : undefined,
    orderNotes: String(raw.order_notes || ''),
    status: normalizeSupabaseOrderStatus(raw.order_status),
    courierName: String(raw.courier_name || ''),
    trackingNumber: String(raw.tracking_number || ''),
    deliveryDate: raw.estimated_delivery_date ? String(raw.estimated_delivery_date) : undefined,
    deliveredAt: raw.delivered_at ? String(raw.delivered_at) : undefined,
    statusHistory,
    createdAt: String(raw.created_at || new Date().toISOString()),
    updatedAt: String(raw.updated_at || raw.created_at || new Date().toISOString()),
  };
}

export async function fetchMyOrders(): Promise<Order[]> {
  const headers = await getUserAuthHeaders();
  const res = await fetch('/api/orders/my', {
    method: 'GET',
    headers,
  });
  const data = await parseApiJson<{ orders: Array<Record<string, unknown>> }>(res);
  return Array.isArray(data.orders) ? data.orders.map(mapSupabaseOrderRow) : [];
}

export async function trackOrderByNumber(orderNumber: string): Promise<Order> {
  const headers = await getUserAuthHeaders();
  const res = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/track`, {
    method: 'GET',
    headers,
  });
  const data = await parseApiJson<{ order: Record<string, unknown> }>(res);
  return mapSupabaseOrderRow(data.order);
}

export async function fetchAdminOrders(): Promise<Order[]> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/orders', {
    method: 'GET',
    headers,
  });
  const data = await parseApiJson<{ orders: Array<Record<string, unknown>> }>(res);
  return Array.isArray(data.orders) ? data.orders.map(mapSupabaseOrderRow) : [];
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
