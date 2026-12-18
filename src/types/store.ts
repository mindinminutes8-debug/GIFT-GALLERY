export interface Subcategory {
  name: string;
  slug: string;
  parentSlug?: string;
}

export interface Category {
  name: string;
  slug: string;
  icon?: any;
  image: string;
  description: string;
  subcategories: Subcategory[];
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  skuNormalized: string;
  description: string;
  price: number;
  oldPrice?: number;
  discount?: number;
  category: string;
  categorySlug: string;
  subcategorySlug?: string;
  additionalCategories?: { categorySlug: string; subcategorySlug?: string }[];
  occasion?: string[];
  recipient?: string[];
  tags?: string[];
  image: string;
  images: string[];
  additionalImages?: string[];
  isBestseller?: boolean;
  isFeatured?: boolean;
  isPersonalized?: boolean;
  rating: number;
  reviewCount: number;
  stock: number;
  status: 'active' | 'inactive';
  specifications?: Record<string, string>;
  createdAt?: string;
  updatedAt?: string;
}

export interface CartItem extends Product {
  quantity: number;
  giftMessage?: string;
  giftWrap?: boolean;
}

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'packed'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type PaymentMethodType = 'UPI' | 'COD' | 'BANK_TRANSFER' | 'STRIPE';
export type PaymentVerificationStatus =
  | 'pending'
  | 'pending_verification'
  | 'paid'
  | 'rejected'
  | 'failed'
  | 'refunded';

export interface PaymentSettings {
  payeeName: string;
  upiId: string;
  secondaryUpiId: string;
  secondaryPayeeName: string;
  accountHolder: string;
  accountNumber: string;
  ifscCode: string;
  bankName: string;
  instructions: string;
  uploadedQrUrl: string;
  uploadedQrPath?: string;
  enableUpi: boolean;
  enableBankTransfer: boolean;
  enableStripe: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface SeoSettings {
  siteName: string;
  siteTitle: string;
  metaDescription: string;
  keywords: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  twitterCard: 'summary_large_image' | 'summary';
  canonicalBaseUrl: string;
  robots: 'index, follow' | 'noindex, nofollow';
  updatedAt?: string;
  updatedBy?: string;
}

export type ShippingPricingMode = 'zone' | 'flat';
export type ShippingZone = 'zone_1' | 'zone_2' | 'zone_3';

export interface ShippingSettings {
  pricingMode: ShippingPricingMode;
  freeShippingThreshold: number;
  flatShippingFee: number;
  zone1Fee: number;
  zone2Fee: number;
  zone3Fee: number;
  zone1Timeline: string;
  zone2Timeline: string;
  zone3Timeline: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface OrderShipping {
  fullName: string;
  address: string;
  city: string;
  zipCode: string;
  phone: string;
  email: string;
}

export interface OrderStatusHistoryItem {
  id: string;
  previousStatus?: string | null;
  newStatus: OrderStatus;
  note: string;
  courierName?: string;
  trackingNumber?: string;
  location?: string;
  changedBy?: string;
  changedByRole?: 'system' | 'admin' | 'customer';
  createdAt: string;
}

export interface Order {
  id: string;
  userId: string;
  userEmail: string;
  items: CartItem[];
  subtotal: number;
  originalSubtotal?: number;
  shippingCharge?: number;
  distanceZone?: ShippingZone;
  distanceZoneLabel?: string;
  deliveryTimeline?: string;
  codFee?: number;
  pointsRedeemed?: number;
  pointsDiscount?: number;
  pointsEarned?: number;
  loyaltyProcessed?: boolean;
  shipping: OrderShipping;
  shippingState?: string;
  paymentMethod: PaymentMethodType;
  paidTo?: 'primary' | 'alternate';
  upiIdPaidTo?: string;
  paymentStatus?: PaymentVerificationStatus;
  codCollectedAmount?: number;
  stripeSessionId?: string;
  utrNumber?: string;
  paymentScreenshotUrl?: string;
  paymentScreenshotId?: string;
  adminPaymentNote?: string;
  orderNotes?: string;
  status: OrderStatus;
  courierName?: string;
  trackingNumber?: string;
  createdAt: string;
  updatedAt?: string;
  deliveryDate?: string;
  deliveredAt?: string;
  statusHistory?: OrderStatusHistoryItem[];
  source?: 'firestore' | 'supabase';
  orderNumber?: string;
  paymentId?: string;
}

export interface LoyaltyTransaction {
  id: string;
  userId: string;
  type: 'earned' | 'redeemed' | 'bonus';
  points: number;
  description: string;
  orderId?: string;
  createdAt: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  name?: string;
  role: 'user' | 'admin';
  wishlist?: string[];
  recentSearches?: string[];
  loyaltyPoints: number;
  lifetimePointsEarned: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductInput {
  name: string;
  sku: string;
  description: string;
  price: number;
  oldPrice?: number;
  categorySlug: string;
  subcategorySlug?: string;
  images: string[];
  stock: number;
  status: 'active' | 'inactive';
  isFeatured?: boolean;
  isBestseller?: boolean;
  isPersonalized?: boolean;
  occasion?: string[];
  recipient?: string[];
  rating?: number;
  reviewCount?: number;
  createdAt?: string;
}

export interface BulkImportRow {
  rowNumber: number;
  rawName: string;
  rawSku: string;
  rawCategory: string;
  input?: ProductInput;
  errors: string[];
  isValid: boolean;
}

export type AppointmentStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled';

export interface BookingAppointment {
  id: string;
  bookingCode: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  appointmentType: string;
  preferredDate: string;
  preferredTime: string;
  occasion: string;
  estimatedBudget: string;
  notes: string;
  status: AppointmentStatus;
  userId?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface BookingAppointmentInput {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  appointmentType: string;
  preferredDate: string;
  preferredTime: string;
  occasion?: string;
  estimatedBudget?: string;
  notes?: string;
}

