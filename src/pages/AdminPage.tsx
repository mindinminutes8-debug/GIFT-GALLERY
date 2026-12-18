import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Download,
  Edit,
  FileSpreadsheet,
  Globe,
  LayoutGrid,
  Loader2,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Star,
  Tag,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { AdminLoginScreen } from '../components/admin/AdminLoginScreen';
import { AppointmentsPanel } from '../components/admin/AppointmentsPanel';
import { OrdersPanel } from '../components/admin/OrdersPanel';
import { PaymentSettingsPanel } from '../components/admin/PaymentSettingsPanel';
import { SeoSettingsPanel } from '../components/admin/SeoSettingsPanel';
import { ShippingSettingsPanel } from '../components/admin/ShippingSettingsPanel';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { CATEGORIES, OCCASIONS } from '../data/storeConfig';
import { getSupabaseClient } from '../lib/supabase';
import {
  bulkCreateProducts,
  createProduct,
  deleteProduct,
  deleteProductsByIds,
  downloadBulkTemplate,
  fetchAllProductsFromSupabase,
  isSkuDuplicate,
  isValidImageUrl,
  parseBulkProductsFile,
  patchProductFields,
  syncAllProductsToSupabase,
  updateProduct,
  uploadProductImages,
  validateProductInput,
} from '../services/productService';
import {
  fetchAdminOrders,
  syncAdminCategories,
} from '../services/supabaseApiService';
import { BulkImportRow, Order, Product, ProductInput } from '../types/store';
import {
  extractErrorMessage,
  formatINR,
  getDiscountPercent,
  getProductImages,
} from '../utils/formatters';

const RECIPIENTS_LIST = [
  'Parents',
  'Friends',
  'Partners / Spouse',
  'Kids',
  'Corporate / Colleagues',
  'Home & Living',
];

const SyncIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);

interface ProductFormState {
  name: string;
  sku: string;
  description: string;
  price: string;
  oldPrice: string;
  categorySlug: string;
  subcategorySlug: string;
  images: string[];
  stock: string;
  status: 'active' | 'inactive';
  isFeatured: boolean;
  isBestseller: boolean;
  isPersonalized: boolean;
  occasion: string[];
  recipient: string[];
  rating: number;
  reviewCount: number;
  createdAt?: string;
}

const emptyFormState = (): ProductFormState => ({
  name: '',
  sku: '',
  description: '',
  price: '',
  oldPrice: '',
  categorySlug: CATEGORIES[0].slug,
  subcategorySlug: '',
  images: [],
  stock: '10',
  status: 'active',
  isFeatured: true,
  isBestseller: false,
  isPersonalized: false,
  occasion: [],
  recipient: [],
  rating: 5,
  reviewCount: 0,
});

type AdminTab =
  | 'payment'
  | 'shipping'
  | 'orders'
  | 'appointments'
  | 'seo'
  | 'overview'
  | 'products'
  | 'categories';

export const AdminPage: React.FC = () => {
  const { user, isAdmin, loading: authLoading, logout } = useAuth();
  const [adminSession, setAdminSession] = useState<Session | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [firebaseAdminVerified, setFirebaseAdminVerified] = useState(false);
  const [checkingFirebaseAdmin, setCheckingFirebaseAdmin] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    const verifySupabaseAdminSession = async (
      client: Awaited<ReturnType<typeof getSupabaseClient>>,
      candidate: Session | null
    ): Promise<Session | null> => {
      if (!candidate?.access_token) return null;
      try {
        const res = await fetch('/api/admin/me', {
          method: 'GET',
          headers: { Authorization: `Bearer ${candidate.access_token}` },
        });
        if (res.ok) return candidate;
        await client.auth.signOut().catch(() => {});
        return null;
      } catch {
        return null;
      }
    };

    getSupabaseClient()
      .then(async (client) => {
        const { data, error } = await client.auth.getSession();
        if (!active) return;
        if (error) {
          console.warn('[Supabase Admin Auth] Session check failed:', error);
          setSessionError(error.message || 'Unable to verify Supabase session.');
        }
        const verifiedSession = await verifySupabaseAdminSession(client, data.session ?? null);
        if (!active) return;
        setAdminSession(verifiedSession);
        setCheckingSession(false);

        const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
          if (!active) return;
          if (!nextSession) {
            setAdminSession(null);
            return;
          }
          void verifySupabaseAdminSession(client, nextSession).then((verified) => {
            if (active) setAdminSession(verified);
          });
        });
        unsubscribe = () => listener.subscription.unsubscribe();
      })
      .catch((err) => {
        if (!active) return;
        setSessionError(
          err instanceof Error ? err.message : 'Unable to initialize Supabase client.'
        );
        setCheckingSession(false);
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    let active = true;

    if (authLoading) {
      setCheckingFirebaseAdmin(true);
      return () => {
        active = false;
      };
    }

    if (!user || !isAdmin) {
      setFirebaseAdminVerified(false);
      setCheckingFirebaseAdmin(false);
      return () => {
        active = false;
      };
    }

    setCheckingFirebaseAdmin(true);
    user
      .getIdToken()
      .then(async (idToken) => {
        const res = await fetch('/api/admin/me', {
          method: 'GET',
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (!active) return;
        if (res.ok) {
          setFirebaseAdminVerified(true);
          setSessionError(null);
        } else {
          setFirebaseAdminVerified(false);
          setSessionError('Administrator access could not be verified for this account.');
        }
      })
      .catch(() => {
        if (!active) return;
        setFirebaseAdminVerified(false);
        setSessionError('Unable to verify administrator access with the server.');
      })
      .finally(() => {
        if (active) setCheckingFirebaseAdmin(false);
      });

    return () => {
      active = false;
    };
  }, [user, isAdmin, authLoading]);

  if (checkingSession || authLoading || checkingFirebaseAdmin) {
    return (
      <div className="min-h-[75vh] bg-cream flex flex-col items-center justify-center gap-3 px-4">
        <Loader2 className="w-8 h-8 animate-spin text-burgundy" />
        <p className="text-xs font-bold uppercase tracking-widest text-stone-500">
          Verifying administrator access...
        </p>
      </div>
    );
  }

  const hasAdminAccess = firebaseAdminVerified || Boolean(adminSession);

  if (!hasAdminAccess) {
    return (
      <div>
        {sessionError && (
          <div className="max-w-md mx-auto mt-6 px-4">
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{sessionError}</span>
            </div>
          </div>
        )}
        <AdminLoginScreen onSignedIn={(session) => setAdminSession(session)} />
      </div>
    );
  }

  return (
    <AdminDashboard
      adminSession={adminSession}
      firebaseAdminEmail={firebaseAdminVerified ? user?.email || null : null}
      onSignedOut={async () => {
        setAdminSession(null);
        setFirebaseAdminVerified(false);
        if (user) {
          await logout();
        }
      }}
    />
  );
};

interface AdminDashboardProps {
  adminSession: Session | null;
  firebaseAdminEmail: string | null;
  onSignedOut: () => void | Promise<void>;
}

const AdminDashboard: React.FC<AdminDashboardProps> = ({
  adminSession,
  firebaseAdminEmail,
  onSignedOut,
}) => {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTabParam = searchParams.get('tab') as AdminTab | null;
  const validTabs: AdminTab[] = [
    'payment',
    'shipping',
    'orders',
    'appointments',
    'seo',
    'overview',
    'products',
    'categories',
  ];
  const defaultTab: AdminTab =
    initialTabParam && validTabs.includes(initialTabParam) ? initialTabParam : 'products';

  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [activeTab, setActiveTabState] = useState<AdminTab>(defaultTab);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const setActiveTab = (tab: AdminTab) => {
    setActiveTabState(tab);
    setSearchParams({ tab }, { replace: true });
  };

  // Filters for products table
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  // Modal editor state: null = closed, 'new' = add new, string = editing product ID
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<ProductFormState>(emptyFormState);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formAlert, setFormAlert] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [imageUrlInput, setImageUrlInput] = useState('');

  // Quick inline edit price/stock & quick toggles
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [inlinePrice, setInlinePrice] = useState('');
  const [inlineOldPrice, setInlineOldPrice] = useState('');
  const [inlineStock, setInlineStock] = useState('');
  const [savingInlineId, setSavingInlineId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deletingProduct, setDeletingProduct] = useState(false);

  // Bulk import modal
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkRows, setBulkRows] = useState<BulkImportRow[]>([]);
  const [bulkFileName, setBulkFileName] = useState('');
  const [parsingBulk, setParsingBulk] = useState(false);
  const [importingBulk, setImportingBulk] = useState(false);

  // One-time full product sync to Supabase
  const [syncingProducts, setSyncingProducts] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{
    syncedCount: number;
    totalCount: number;
  } | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadProducts = useCallback(async () => {
    setLoadingProducts(true);
    setProductsError(null);
    try {
      const list = await fetchAllProductsFromSupabase();
      setProducts(list);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setProductsError(msg);
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  const loadOrders = useCallback(async () => {
    setLoadingOrders(true);
    setOrdersError(null);
    try {
      const supaOrders = await fetchAdminOrders();
      supaOrders.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      setOrders(supaOrders);
    } catch (err) {
      const msg = extractErrorMessage(err) || 'Failed to load orders from Supabase.';
      setOrdersError(msg);
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
    loadOrders();
  }, [loadProducts, loadOrders]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      if (adminSession) {
        const client = await getSupabaseClient();
        await client.auth.signOut();
      }
      await onSignedOut();
      showToast('Signed out of Admin Panel.');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSigningOut(false);
    }
  };

  const stats = useMemo(() => {
    const totalRevenue = orders
      .filter((o) => o.status !== 'cancelled' && o.paymentStatus !== 'rejected')
      .reduce((sum, o) => sum + (Number(o.subtotal) || 0), 0);
    const activeProducts = products.filter((p) => p.status === 'active').length;
    const lowStock = products.filter((p) => p.stock < 5).length;
    const pendingPayments = orders.filter(
      (o) => !o.paymentStatus || o.paymentStatus === 'pending' || o.paymentStatus === 'pending_verification'
    ).length;
    return {
      totalRevenue,
      totalOrders: orders.length,
      activeProducts,
      totalProducts: products.length,
      lowStock,
      pendingPayments,
    };
  }, [orders, products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.categorySlug !== categoryFilter) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matches =
          p.name.toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [products, categoryFilter, statusFilter, searchTerm]);

  const computedDiscount = getDiscountPercent(
    Number(formState.price) || 0,
    formState.oldPrice ? Number(formState.oldPrice) : undefined
  );

  const openNewModal = () => {
    setFormState(emptyFormState());
    setFormErrors({});
    setFormAlert(null);
    setImageUrlInput('');
    setEditingId('new');
  };

  const openEditModal = (product: Product) => {
    setFormState({
      name: product.name,
      sku: product.sku,
      description: product.description,
      price: String(product.price),
      oldPrice: product.oldPrice ? String(product.oldPrice) : '',
      categorySlug: product.categorySlug || CATEGORIES[0].slug,
      subcategorySlug: product.subcategorySlug || '',
      images: getProductImages(product),
      stock: String(product.stock),
      status: product.status,
      isFeatured: !!product.isFeatured,
      isBestseller: !!product.isBestseller,
      isPersonalized: !!product.isPersonalized,
      occasion: product.occasion || [],
      recipient: product.recipient || [],
      rating: product.rating || 5,
      reviewCount: product.reviewCount || 0,
      createdAt: product.createdAt,
    });
    setFormErrors({});
    setFormAlert(null);
    setImageUrlInput('');
    setEditingId(product.id);
  };

  const autoGenerateSku = () => {
    const prefix = (formState.categorySlug || 'GG')
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 4)
      .toUpperCase();
    const rand = Math.floor(1000 + Math.random() * 9000);
    setFormState((prev) => ({ ...prev, sku: `GG-${prefix}-${rand}` }));
    setFormErrors((prev) => ({ ...prev, sku: '' }));
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remainingSlots = Math.max(0, 10 - formState.images.length);
    const toUpload = files.slice(0, remainingSlots);
    if (toUpload.length === 0) {
      showToast('Maximum 10 product images allowed.', 'error');
      return;
    }

    setUploadingImages(true);
    setUploadProgress(0);
    try {
      const urls = await uploadProductImages(
        toUpload,
        formState.sku || 'product',
        (pct) => setUploadProgress(pct)
      );
      setFormState((prev) => ({
        ...prev,
        images: [...prev.images, ...urls].slice(0, 10),
      }));
      setFormErrors((prev) => ({ ...prev, images: '' }));
      showToast(`Uploaded ${urls.length} image(s)`);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setUploadingImages(false);
      setUploadProgress(0);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const trimmed = imageUrlInput.trim();
    if (!isValidImageUrl(trimmed)) {
      showToast('Please enter a valid https:// image URL.', 'error');
      return;
    }
    if (formState.images.length >= 10) {
      showToast('Maximum 10 images reached.', 'error');
      return;
    }
    setFormState((prev) => ({
      ...prev,
      images: [...prev.images, trimmed],
    }));
    setImageUrlInput('');
    setFormErrors((prev) => ({ ...prev, images: '' }));
  };

  const makePrimaryImage = (idx: number) => {
    if (idx === 0) return;
    setFormState((prev) => {
      const copy = [...prev.images];
      const [picked] = copy.splice(idx, 1);
      copy.unshift(picked);
      return { ...prev, images: copy };
    });
  };

  const removeImageAt = (idx: number) => {
    setFormState((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== idx),
    }));
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormAlert(null);

    const payload: ProductInput = {
      name: formState.name,
      sku: formState.sku,
      description: formState.description,
      price: Number(formState.price),
      oldPrice: formState.oldPrice ? Number(formState.oldPrice) : undefined,
      categorySlug: formState.categorySlug,
      subcategorySlug: formState.subcategorySlug,
      images: formState.images,
      stock: Number(formState.stock),
      status: formState.status,
      isFeatured: formState.isFeatured,
      isBestseller: formState.isBestseller,
      isPersonalized: formState.isPersonalized,
      occasion: formState.occasion,
      recipient: formState.recipient,
      rating: formState.rating,
      reviewCount: formState.reviewCount,
      createdAt: formState.createdAt,
    };

    const validation = validateProductInput(payload);
    if (!validation.valid) {
      setFormErrors(validation.errors);
      const joined = Object.values(validation.errors).join(' ');
      setFormAlert(joined || validation.firstError || 'Please fix the highlighted fields.');
      showToast(validation.firstError || 'Please fix the highlighted fields.', 'error');
      return;
    }

    setSavingProduct(true);
    try {
      const excludeId = editingId && editingId !== 'new' ? editingId : undefined;
      if (await isSkuDuplicate(payload.sku, excludeId)) {
        const msg = `SKU "${payload.sku.trim()}" is already assigned to another product.`;
        setFormErrors({ sku: msg });
        setFormAlert(msg);
        showToast(msg, 'error');
        setSavingProduct(false);
        return;
      }

      if (editingId && editingId !== 'new') {
        const updated = await updateProduct(editingId, payload, { skipDuplicateCheck: true });
        setProducts((prev) => prev.map((item) => (item.id === editingId ? updated : item)));
        showToast('Product updated in Supabase!');
      } else {
        const created = await createProduct(payload, { skipDuplicateCheck: true });
        setProducts((prev) => [created, ...prev]);
        showToast('Product published to Supabase!');
      }
      setProductsError(null);
      setFormAlert(null);
      setEditingId(null);
    } catch (err) {
      console.warn('Save product error:', err);
      const msg = extractErrorMessage(err);
      setFormAlert(msg);
      setProductsError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingProduct(false);
    }
  };

  const startInlineEdit = (p: Product) => {
    setInlineEditId(p.id);
    setInlinePrice(String(p.price));
    setInlineOldPrice(p.oldPrice ? String(p.oldPrice) : '');
    setInlineStock(String(p.stock));
  };

  const saveInlineEdit = async (p: Product) => {
    const newPrice = Number(inlinePrice);
    const newOldPrice = inlineOldPrice ? Number(inlineOldPrice) : undefined;
    const newStock = Number(inlineStock);

    if (!Number.isFinite(newPrice) || newPrice < 1) {
      showToast('Selling price must be at least ₹1.', 'error');
      return;
    }
    if (newOldPrice !== undefined && newOldPrice < newPrice) {
      showToast('MRP must be greater than or equal to Selling Price.', 'error');
      return;
    }
    if (!Number.isInteger(newStock) || newStock < 0) {
      showToast('Stock must be a whole number (0 or higher).', 'error');
      return;
    }

    setSavingInlineId(p.id);
    setProductsError(null);
    try {
      const updated = await patchProductFields(p.id, {
        price: Math.round(newPrice * 100) / 100,
        old_price: newOldPrice !== undefined ? Math.round(newOldPrice * 100) / 100 : null,
        discount: getDiscountPercent(newPrice, newOldPrice),
        stock: newStock,
      });
      setProducts((prev) => prev.map((item) => (item.id === p.id ? updated : item)));
      setInlineEditId(null);
      showToast(`Updated price & stock for ${p.name}`);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setProductsError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingInlineId(null);
    }
  };

  const toggleProductStatus = async (p: Product) => {
    const nextStatus: 'active' | 'inactive' = p.status === 'active' ? 'inactive' : 'active';
    setTogglingId(p.id);
    setProductsError(null);
    try {
      const updated = await patchProductFields(p.id, { status: nextStatus });
      setProducts((prev) => prev.map((item) => (item.id === p.id ? updated : item)));
      showToast(
        `${p.name} is now ${
          nextStatus === 'active'
            ? 'Active (visible to customers)'
            : 'Inactive (hidden from customers)'
        }`
      );
    } catch (err) {
      const msg = extractErrorMessage(err);
      setProductsError(msg);
      showToast(msg, 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const toggleProductFeatured = async (p: Product) => {
    const nextFeatured = !p.isFeatured;
    setTogglingId(p.id);
    setProductsError(null);
    try {
      const updated = await patchProductFields(p.id, { is_featured: nextFeatured });
      setProducts((prev) => prev.map((item) => (item.id === p.id ? updated : item)));
      showToast(
        nextFeatured
          ? `"${p.name}" marked as Featured.`
          : `"${p.name}" removed from Featured.`
      );
    } catch (err) {
      const msg = extractErrorMessage(err);
      setProductsError(msg);
      showToast(msg, 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletingProduct(true);
    setProductsError(null);
    try {
      await deleteProduct(deleteTarget.id);
      setProducts((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      showToast(`"${deleteTarget.name}" permanently deleted from Supabase.`);
      setDeleteTarget(null);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setProductsError(msg);
      showToast(msg, 'error');
    } finally {
      setDeletingProduct(false);
    }
  };

  const handleClearAllProducts = async () => {
    setClearingAll(true);
    setProductsError(null);
    try {
      await deleteProductsByIds(products.map((p) => p.id));
      setProducts([]);
      showToast('All products removed from Supabase.');
      setConfirmClearAll(false);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setProductsError(msg);
      showToast(`Failed to clear catalog: ${msg}`, 'error');
    } finally {
      setClearingAll(false);
    }
  };

  const handleBulkFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkFileName(file.name);
    setParsingBulk(true);
    try {
      const parsed = await parseBulkProductsFile(file, products);
      setBulkRows(parsed);
      const validCount = parsed.filter((r) => r.isValid).length;
      showToast(`Parsed ${parsed.length} row(s): ${validCount} ready to import.`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to parse file. Check columns and try again.', 'error');
      setBulkRows([]);
    } finally {
      setParsingBulk(false);
      e.target.value = '';
    }
  };

  const handleConfirmBulkImport = async () => {
    const validInputs = bulkRows
      .filter((r) => r.isValid && r.input)
      .map((r) => r.input as ProductInput);
    if (validInputs.length === 0) {
      showToast('No valid rows available to import.', 'error');
      return;
    }
    setImportingBulk(true);
    setProductsError(null);
    try {
      const created = await bulkCreateProducts(validInputs);
      setProducts((prev) => [...created, ...prev]);
      showToast(`Successfully imported ${created.length} product(s) into Supabase!`);
      setBulkRows([]);
      setBulkFileName('');
      setBulkModalOpen(false);
    } catch (err) {
      const msg = extractErrorMessage(err);
      setProductsError(msg);
      showToast(msg, 'error');
    } finally {
      setImportingBulk(false);
    }
  };

  const handleSyncAllProductsToSupabase = async () => {
    if (syncingProducts) return;
    setSyncingProducts(true);
    setSyncProgress(null);
    setSyncFeedback(null);
    try {
      const result = await syncAllProductsToSupabase(products, (progress) => {
        setSyncProgress(progress);
      });
      if (result.syncedCount === 0) {
        const msg = 'No products were found to sync to Supabase.';
        setSyncFeedback({ type: 'success', message: msg });
        showToast(msg, 'info');
      } else {
        const batchLabel =
          result.batchesCompleted === 1 ? '1 batch' : `${result.batchesCompleted} batches`;
        const msg = `Synced ${result.syncedCount} ${
          result.syncedCount === 1 ? 'product' : 'products'
        } to Supabase in ${batchLabel} (no existing rows deleted).`;
        setSyncFeedback({ type: 'success', message: msg });
        showToast(msg, 'success');
      }
      await loadProducts();
    } catch (err) {
      const exactError = err instanceof Error ? err.message : extractErrorMessage(err);
      setSyncFeedback({ type: 'error', message: exactError });
      showToast(exactError, 'error');
    } finally {
      setSyncingProducts(false);
      setSyncProgress(null);
    }
  };

  const toggleTag = (field: 'occasion' | 'recipient', val: string) => {
    setFormState((prev) => {
      const exists = prev[field].includes(val);
      return {
        ...prev,
        [field]: exists ? prev[field].filter((v) => v !== val) : [...prev[field], val],
      };
    });
  };

  const primarySidebarItems = [
    {
      id: 'payment' as const,
      icon: CreditCard,
      label: 'Payment Settings',
    },
    {
      id: 'shipping' as const,
      icon: Truck,
      label: 'Shipping & Delivery',
    },
    {
      id: 'orders' as const,
      icon: ShoppingBag,
      label: 'Orders',
      badge: stats.pendingPayments > 0 ? stats.pendingPayments : undefined,
    },
    {
      id: 'appointments' as const,
      icon: Calendar,
      label: 'Appointments',
    },
  ];

  const catalogSidebarItems = [
    { id: 'overview' as const, icon: BarChart3, label: 'Overview' },
    { id: 'products' as const, icon: Package, label: `Products (${products.length})` },
    { id: 'categories' as const, icon: LayoutGrid, label: 'Categories' },
    { id: 'seo' as const, icon: Globe, label: 'SEO & Meta Tags' },
  ];

  return (
    <div className="min-h-screen bg-cream">
      {/* Admin Top Header */}
      <div className="bg-burgundy text-white pt-7 pb-12 sm:py-10 border-b border-gold/20">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 text-gold text-[10px] font-black uppercase tracking-widest">
                <ShieldCheck className="w-3 h-3" /> Authorized Admin Panel
              </div>
              <h1 className="text-2xl sm:text-4xl font-serif font-black uppercase tracking-tight">
                Gift Gallery Admin
              </h1>
              <p className="text-white/65 font-bold uppercase text-[10px] tracking-[0.2em]">
                Payment Configuration, Order Verification & Catalog Controls
              </p>
            </div>
            <div className="flex items-center gap-3">
              {(firebaseAdminEmail || adminSession?.user?.email) && (
                <div className="px-3.5 py-2 rounded-2xl bg-white/10 border border-white/15 text-xs">
                  <span className="text-white/60 block text-[9px] font-black uppercase tracking-wider">
                    {firebaseAdminEmail ? 'Verified Store Admin' : 'Supabase Admin'}
                  </span>
                  <span className="font-bold text-gold">
                    {firebaseAdminEmail || adminSession?.user?.email}
                  </span>
                </div>
              )}
              <button
                type="button"
                disabled={signingOut}
                onClick={handleSignOut}
                className="h-10 px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                {signingOut ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogOut className="w-3.5 h-3.5" />
                )}
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Sidebar + Content Container */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 -mt-6 pb-20">
        <div className="flex flex-col lg:flex-row gap-6 lg:gap-8 items-start">
          {/* Sidebar Navigation */}
          <aside className="w-full lg:w-64 shrink-0 bg-white rounded-2xl sm:rounded-3xl border border-gold-light shadow-xl shadow-burgundy/5 p-3 sm:p-4 lg:sticky lg:top-24">
            <div className="lg:space-y-4">
              <div>
                <p className="hidden lg:block px-3 pb-2 text-[10px] font-black uppercase tracking-widest text-stone-400">
                  Payments & Orders
                </p>
                <div className="flex lg:flex-col gap-1.5 overflow-x-auto no-scrollbar pb-1 lg:pb-0">
                  {primarySidebarItems.map((item) => {
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveTab(item.id)}
                        className={`flex items-center justify-between gap-2.5 px-3.5 py-3 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-burgundy text-gold shadow-md'
                            : 'text-burgundy hover:bg-cream-dark'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <item.icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </span>
                        {item.badge !== undefined && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-black ${
                              active ? 'bg-gold text-burgundy' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}

                  {/* Mobile inline divider */}
                  <div className="lg:hidden w-px bg-gold-light/60 mx-1 shrink-0" />

                  <p className="hidden lg:block px-3 pt-3 pb-1 text-[10px] font-black uppercase tracking-widest text-stone-400 border-t border-gold-light/40 mt-2">
                    Storefront Catalog
                  </p>
                  {catalogSidebarItems.map((item) => {
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveTab(item.id)}
                        className={`flex items-center gap-2.5 px-3.5 py-3 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-burgundy text-gold shadow-md'
                            : 'text-burgundy hover:bg-cream-dark'
                        }`}
                      >
                        <item.icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>

          {/* Main Workspace Area */}
          <div className="flex-1 min-w-0 w-full">
            <AnimatePresence mode="wait">
              {activeTab === 'payment' && (
                <motion.div
                  key="payment"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                >
                  <PaymentSettingsPanel />
                </motion.div>
              )}

              {activeTab === 'shipping' && (
                <motion.div
                  key="shipping"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                >
                  <ShippingSettingsPanel />
                </motion.div>
              )}

              {activeTab === 'seo' && (
                <motion.div
                  key="seo"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                >
                  <SeoSettingsPanel />
                </motion.div>
              )}

              {activeTab === 'appointments' && (
                <motion.div
                  key="appointments"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                >
                  <AppointmentsPanel />
                </motion.div>
              )}

              {activeTab === 'overview' && (
                <motion.div
                  key="overview"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  className="space-y-8 sm:space-y-12"
                >
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
                {[
                  {
                    label: 'Total Revenue',
                    val: formatINR(stats.totalRevenue),
                    icon: ShieldCheck,
                    color: 'text-green-600',
                  },
                  {
                    label: 'Total Orders',
                    val: stats.totalOrders,
                    icon: ShoppingBag,
                    color: 'text-burgundy',
                  },
                  {
                    label: 'Active Products',
                    val: `${stats.activeProducts} / ${stats.totalProducts}`,
                    icon: Star,
                    color: 'text-gold',
                  },
                  {
                    label: 'Low Stock Alert',
                    val: stats.lowStock,
                    icon: Truck,
                    color: 'text-red-500',
                  },
                ].map((kpi, idx) => (
                  <div
                    key={idx}
                    className="bg-white p-4 sm:p-8 rounded-2xl sm:rounded-[32px] border border-gold-light shadow-xl shadow-burgundy/5 flex flex-col gap-3 sm:gap-4"
                  >
                    <div
                      className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-cream-dark flex items-center justify-center ${kpi.color}`}
                    >
                      <kpi.icon className="w-5 h-5 sm:w-6 sm:h-6" />
                    </div>
                    <div>
                      <p className="text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-text-main/40">
                        {kpi.label}
                      </p>
                      <p className="text-lg sm:text-2xl font-mono font-black text-burgundy tabular-nums">
                        {kpi.val}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-white rounded-2xl sm:rounded-[32px] border border-gold-light p-5 sm:p-8 shadow-xl shadow-burgundy/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg sm:text-xl font-serif font-bold text-burgundy">
                    Product Catalog Controls
                  </h2>
                  <p className="text-xs sm:text-sm text-stone-600 mt-0.5">
                    Add products individually with multiple Cloud Storage images or import via CSV /
                    Excel.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('products');
                      setBulkModalOpen(true);
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-cream-dark hover:bg-gold/20 text-burgundy border border-gold-light text-xs font-bold inline-flex items-center justify-center gap-2 transition-all flex-1 sm:flex-none"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-gold" />
                    Bulk Import
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('products');
                      openNewModal();
                    }}
                    className="btn-primary min-h-[44px] px-5 text-xs flex-1 sm:flex-none"
                  >
                    <Plus className="w-4 h-4" />
                    Add Product
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'products' && (
            <motion.div
              key="products"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6"
            >
              {/* Toolbar */}
              <div className="bg-white rounded-2xl sm:rounded-[32px] border border-gold-light p-4 sm:p-6 shadow-xl shadow-burgundy/5 space-y-4">
                <div className="flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
                  <div className="flex flex-wrap items-center gap-2.5 flex-1">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Search by Name, SKU, Category..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full h-11 pl-10 pr-4 rounded-xl bg-cream-dark border border-gold-light text-xs font-medium text-burgundy outline-none focus:border-burgundy"
                      />
                    </div>
                    <select
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      className="h-11 px-3 rounded-xl bg-cream-dark border border-gold-light text-xs font-bold text-burgundy outline-none"
                    >
                      <option value="all">All Categories</option>
                      {CATEGORIES.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="h-11 px-3 rounded-xl bg-cream-dark border border-gold-light text-xs font-bold text-burgundy outline-none"
                    >
                      <option value="all">All Status</option>
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {products.length > 0 && !confirmClearAll && (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(true)}
                        className="h-11 px-3.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold"
                      >
                        Clear All
                      </button>
                    )}
                    {confirmClearAll && (
                      <div className="flex items-center gap-2 bg-red-50 px-3 py-1.5 rounded-xl border border-red-200">
                        <span className="text-xs font-bold text-red-800">
                          Delete all {products.length}?
                        </span>
                        <button
                          type="button"
                          disabled={clearingAll}
                          onClick={handleClearAllProducts}
                          className="px-2.5 py-1 bg-red-600 text-white rounded-lg text-xs font-bold hover:bg-red-700"
                        >
                          {clearingAll ? '...' : 'Yes'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(false)}
                          className="px-2 py-1 text-xs font-bold text-stone-600 hover:text-stone-900"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={syncingProducts}
                      onClick={handleSyncAllProductsToSupabase}
                      className="h-11 px-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-60"
                    >
                      {syncingProducts ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Upload className="w-4 h-4" />
                      )}
                      <span>
                        {syncingProducts
                          ? syncProgress && syncProgress.totalCount > 0
                            ? `Syncing ${syncProgress.syncedCount}/${syncProgress.totalCount}...`
                            : 'Syncing...'
                          : 'Sync all products to Supabase'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={loadingProducts}
                      onClick={loadProducts}
                      className="h-11 px-3.5 rounded-xl bg-cream-dark hover:bg-gold/20 text-burgundy border border-gold-light text-xs font-bold flex items-center justify-center gap-1.5 transition-all disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingProducts ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBulkRows([]);
                        setBulkFileName('');
                        setBulkModalOpen(true);
                      }}
                      className="h-11 px-4 rounded-xl bg-cream-dark hover:bg-gold/20 text-burgundy border border-gold-light text-xs font-bold flex items-center justify-center gap-2 transition-all flex-1 sm:flex-none"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-gold" />
                      <span>Bulk Import</span>
                    </button>
                    <button
                      type="button"
                      onClick={openNewModal}
                      className="btn-primary h-11 px-5 text-xs flex-1 sm:flex-none"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add Product</span>
                    </button>
                  </div>
                </div>
              </div>

              {syncFeedback && (
                <div
                  className={`p-4 rounded-2xl border text-xs sm:text-sm font-medium flex items-start justify-between gap-3 ${
                    syncFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {syncFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span className="break-words">{syncFeedback.message}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSyncFeedback(null)}
                    aria-label="Dismiss sync status"
                    className={
                      syncFeedback.type === 'success'
                        ? 'p-1 text-emerald-600 hover:text-emerald-900'
                        : 'p-1 text-red-500 hover:text-red-700'
                    }
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {productsError && (
                <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-medium flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{productsError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setProductsError(null)}
                    aria-label="Dismiss error"
                    className="p-1 text-red-500 hover:text-red-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Inventory States */}
              {loadingProducts ? (
                <div className="bg-white border border-gold-light rounded-2xl sm:rounded-[32px] p-12 text-center">
                  <Loader2 className="w-8 h-8 animate-spin text-burgundy mx-auto" />
                  <p className="text-xs font-bold text-stone-500 mt-3">
                    Loading product inventory from Supabase...
                  </p>
                </div>
              ) : products.length === 0 ? (
                <div className="bg-white border border-gold-light rounded-2xl sm:rounded-[32px] p-8 sm:p-12 text-center space-y-4 shadow-lg shadow-burgundy/5">
                  <div className="w-16 h-16 bg-cream-dark rounded-2xl flex items-center justify-center mx-auto text-gold border border-gold-light">
                    <Package className="w-8 h-8" />
                  </div>
                  <h3 className="text-xl sm:text-2xl font-serif font-bold text-burgundy">
                    No Products Added Yet
                  </h3>
                  <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
                    Sync existing app products to Supabase, add new products manually, or bulk
                    import from CSV / Excel.
                  </p>
                  <div className="flex flex-wrap justify-center gap-3 pt-1">
                    <button
                      type="button"
                      disabled={syncingProducts}
                      onClick={handleSyncAllProductsToSupabase}
                      className="h-11 px-5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-xs inline-flex items-center gap-2 hover:bg-emerald-100 transition-all disabled:opacity-60"
                    >
                      {syncingProducts ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Upload className="w-4 h-4" />
                      )}
                      {syncingProducts ? 'Syncing to Supabase...' : 'Sync all products to Supabase'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkModalOpen(true)}
                      className="h-11 px-5 rounded-xl bg-cream-dark border border-gold-light text-burgundy font-bold text-xs inline-flex items-center gap-2 hover:bg-gold/20 transition-all"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-gold" /> Bulk Import CSV/Excel
                    </button>
                    <button
                      type="button"
                      onClick={openNewModal}
                      className="btn-primary inline-flex h-11 px-7 text-xs"
                    >
                      <Plus className="w-4 h-4" /> Add First Product
                    </button>
                  </div>
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="bg-white border border-gold-light rounded-2xl sm:rounded-[32px] p-10 text-center space-y-3">
                  <Search className="w-8 h-8 text-gold mx-auto" />
                  <h3 className="text-lg font-serif font-bold text-burgundy">
                    No Matching Products
                  </h3>
                  <p className="text-xs text-stone-500">
                    Try clearing the search query or changing the category/status filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setCategoryFilter('all');
                      setStatusFilter('all');
                    }}
                    className="btn-primary h-10 px-5 text-xs inline-flex"
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                <>
                  {/* Mobile Product Cards */}
                  <div className="md:hidden space-y-3">
                    {filteredProducts.map((p) => {
                      const imgs = getProductImages(p);
                      const disc = getDiscountPercent(p.price, p.oldPrice);
                      const isInline = inlineEditId === p.id;
                      return (
                        <div
                          key={p.id}
                          className="bg-white border border-gold-light rounded-2xl p-4 shadow-sm space-y-3"
                        >
                          <div className="flex gap-3">
                            <div className="relative w-16 h-20 rounded-xl overflow-hidden bg-cream-dark border border-gold-light shrink-0">
                              {imgs[0] ? (
                                <img
                                  src={imgs[0]}
                                  alt={p.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-stone-400">
                                  <Package className="w-5 h-5" />
                                </div>
                              )}
                              {imgs.length > 1 && (
                                <span className="absolute bottom-1 right-1 bg-black/70 text-white text-[9px] font-bold px-1.5 py-0.5 rounded">
                                  +{imgs.length - 1}
                                </span>
                              )}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <h3 className="font-serif font-bold text-sm text-burgundy line-clamp-1">
                                  {p.name}
                                </h3>
                                <button
                                  type="button"
                                  disabled={togglingId === p.id}
                                  onClick={() => toggleProductFeatured(p)}
                                  title={p.isFeatured ? 'Remove from Featured' : 'Mark as Featured'}
                                  aria-label={p.isFeatured ? `Unfeature ${p.name}` : `Feature ${p.name}`}
                                  className="p-1 rounded hover:bg-cream-dark shrink-0 disabled:opacity-50"
                                >
                                  <Star
                                    className={`w-4 h-4 ${
                                      p.isFeatured ? 'text-gold fill-current' : 'text-stone-300'
                                    }`}
                                  />
                                </button>
                              </div>
                              <p className="font-mono text-[10px] font-bold text-stone-500 mt-0.5">
                                SKU: {p.sku}
                              </p>
                              <p className="text-[10px] font-bold uppercase tracking-wider text-gold mt-0.5 truncate">
                                {p.category}
                              </p>
                              <div className="flex flex-wrap items-baseline gap-2 mt-2">
                                <span className="font-mono font-black text-sm text-burgundy">
                                  {formatINR(p.price)}
                                </span>
                                {p.oldPrice && p.oldPrice > p.price && (
                                  <span className="font-mono text-xs text-stone-400 line-through">
                                    {formatINR(p.oldPrice)}
                                  </span>
                                )}
                                {disc > 0 && (
                                  <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                                    {disc}% OFF
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {isInline ? (
                            <div className="p-3 rounded-xl bg-cream-dark border border-gold-light space-y-2.5">
                              <div className="grid grid-cols-3 gap-2">
                                <div>
                                  <label className="text-[9px] font-black uppercase text-stone-500 block">
                                    Selling ₹
                                  </label>
                                  <input
                                    type="number"
                                    min={1}
                                    value={inlinePrice}
                                    onChange={(e) => setInlinePrice(e.target.value)}
                                    className="w-full h-9 px-2 rounded-lg border border-gold-light bg-white text-xs font-mono font-bold text-burgundy"
                                  />
                                </div>
                                <div>
                                  <label className="text-[9px] font-black uppercase text-stone-500 block">
                                    MRP ₹
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    value={inlineOldPrice}
                                    onChange={(e) => setInlineOldPrice(e.target.value)}
                                    className="w-full h-9 px-2 rounded-lg border border-gold-light bg-white text-xs font-mono text-stone-700"
                                  />
                                </div>
                                <div>
                                  <label className="text-[9px] font-black uppercase text-stone-500 block">
                                    Stock
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    value={inlineStock}
                                    onChange={(e) => setInlineStock(e.target.value)}
                                    className="w-full h-9 px-2 rounded-lg border border-gold-light bg-white text-xs font-mono font-bold text-burgundy"
                                  />
                                </div>
                              </div>
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setInlineEditId(null)}
                                  className="px-3 py-1.5 text-xs font-bold text-stone-600 rounded-lg bg-white border border-gold-light"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={savingInlineId === p.id}
                                  onClick={() => saveInlineEdit(p)}
                                  className="px-3 py-1.5 text-xs font-bold text-white rounded-lg bg-burgundy inline-flex items-center gap-1"
                                >
                                  {savingInlineId === p.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="w-3 h-3" />
                                  )}
                                  Save
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-gold-light/40">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => toggleProductStatus(p)}
                                  className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase border transition-all ${
                                    p.status === 'active'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-stone-100 text-stone-600 border-stone-300'
                                  }`}
                                >
                                  {p.status === 'active' ? 'Active' : 'Inactive'}
                                </button>
                                <span
                                  className={`text-[11px] font-mono font-bold ${
                                    p.stock === 0
                                      ? 'text-red-600'
                                      : p.stock < 5
                                        ? 'text-amber-600'
                                        : 'text-stone-600'
                                  }`}
                                >
                                  Stock: {p.stock}
                                </span>
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => startInlineEdit(p)}
                                  className="px-2.5 py-1.5 text-[11px] font-bold text-burgundy bg-cream-dark rounded-lg border border-gold-light"
                                >
                                  Price/Stock
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(p)}
                                  aria-label={`Edit ${p.name}`}
                                  className="p-2 text-burgundy hover:bg-cream-dark rounded-lg"
                                >
                                  <Edit className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(p)}
                                  aria-label={`Delete ${p.name}`}
                                  className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Products Table */}
                  <div className="hidden md:block bg-white rounded-3xl lg:rounded-[32px] border border-gold-light overflow-hidden shadow-xl shadow-burgundy/5">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead className="bg-cream-dark text-[10px] font-black uppercase tracking-widest text-text-main/40 border-b border-gold-light">
                          <tr>
                            <th className="px-5 py-4">Product & SKU</th>
                            <th className="px-5 py-4">Category</th>
                            <th className="px-5 py-4">Price & MRP</th>
                            <th className="px-5 py-4">Stock</th>
                            <th className="px-5 py-4">Status</th>
                            <th className="px-5 py-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gold-light/20">
                          {filteredProducts.map((p) => {
                            const imgs = getProductImages(p);
                            const disc = getDiscountPercent(p.price, p.oldPrice);
                            const isInline = inlineEditId === p.id;

                            return (
                              <tr key={p.id} className="hover:bg-cream-dark/30 transition-colors">
                                <td className="px-5 py-4">
                                  <div className="flex items-center gap-3">
                                    <div className="relative w-12 h-14 rounded-xl overflow-hidden bg-cream-dark border border-gold-light shrink-0">
                                      {imgs[0] ? (
                                        <img
                                          src={imgs[0]}
                                          alt={p.name}
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <div className="w-full h-full flex items-center justify-center text-stone-400">
                                          <Package className="w-4 h-4" />
                                        </div>
                                      )}
                                      {imgs.length > 1 && (
                                        <span className="absolute bottom-0.5 right-0.5 bg-black/75 text-white text-[9px] font-bold px-1 rounded">
                                          +{imgs.length - 1}
                                        </span>
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <p className="font-bold text-sm text-burgundy truncate max-w-[220px]">
                                          {p.name}
                                        </p>
                                        <button
                                          type="button"
                                          disabled={togglingId === p.id}
                                          onClick={() => toggleProductFeatured(p)}
                                          title={
                                            p.isFeatured ? 'Remove from Featured' : 'Mark as Featured'
                                          }
                                          aria-label={
                                            p.isFeatured
                                              ? `Unfeature ${p.name}`
                                              : `Feature ${p.name}`
                                          }
                                          className="p-1 rounded hover:bg-cream-dark shrink-0 disabled:opacity-50"
                                        >
                                          <Star
                                            className={`w-3.5 h-3.5 ${
                                              p.isFeatured
                                                ? 'text-gold fill-current'
                                                : 'text-stone-300 hover:text-gold'
                                            }`}
                                          />
                                        </button>
                                      </div>
                                      <p className="font-mono text-[11px] text-stone-500">
                                        SKU: {p.sku}
                                      </p>
                                    </div>
                                  </div>
                                </td>

                                <td className="px-5 py-4">
                                  <span className="text-xs font-bold text-stone-700">
                                    {p.category}
                                  </span>
                                  {p.subcategorySlug && (
                                    <p className="text-[10px] text-stone-400">{p.subcategorySlug}</p>
                                  )}
                                </td>

                                <td className="px-5 py-4">
                                  {isInline ? (
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="number"
                                        min={1}
                                        value={inlinePrice}
                                        onChange={(e) => setInlinePrice(e.target.value)}
                                        className="w-20 h-9 px-2 rounded-lg border border-gold-light text-xs font-mono font-bold text-burgundy"
                                        title="Selling Price"
                                      />
                                      <input
                                        type="number"
                                        min={0}
                                        value={inlineOldPrice}
                                        onChange={(e) => setInlineOldPrice(e.target.value)}
                                        placeholder="MRP"
                                        className="w-20 h-9 px-2 rounded-lg border border-gold-light text-xs font-mono text-stone-600"
                                        title="Original Price / MRP"
                                      />
                                    </div>
                                  ) : (
                                    <div>
                                      <span className="font-mono font-bold text-burgundy">
                                        {formatINR(p.price)}
                                      </span>
                                      {p.oldPrice && p.oldPrice > p.price && (
                                        <span className="ml-2 font-mono text-xs text-stone-400 line-through">
                                          {formatINR(p.oldPrice)}
                                        </span>
                                      )}
                                      {disc > 0 && (
                                        <span className="block text-[10px] font-black text-emerald-700">
                                          {disc}% OFF
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </td>

                                <td className="px-5 py-4">
                                  {isInline ? (
                                    <input
                                      type="number"
                                      min={0}
                                      value={inlineStock}
                                      onChange={(e) => setInlineStock(e.target.value)}
                                      className="w-20 h-9 px-2 rounded-lg border border-gold-light text-xs font-mono font-bold text-burgundy"
                                    />
                                  ) : (
                                    <span
                                      className={`font-mono text-xs font-bold ${
                                        p.stock === 0
                                          ? 'text-red-600'
                                          : p.stock < 5
                                            ? 'text-amber-600'
                                            : 'text-stone-700'
                                      }`}
                                    >
                                      {p.stock} units
                                    </span>
                                  )}
                                </td>

                                <td className="px-5 py-4">
                                  <button
                                    type="button"
                                    onClick={() => toggleProductStatus(p)}
                                    className={`px-3 py-1 rounded-full text-[10px] font-black uppercase border transition-all ${
                                      p.status === 'active'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                        : 'bg-stone-100 text-stone-600 border-stone-300 hover:bg-stone-200'
                                    }`}
                                  >
                                    {p.status}
                                  </button>
                                </td>

                                <td className="px-5 py-4 text-right">
                                  {isInline ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setInlineEditId(null)}
                                        className="px-2.5 py-1.5 text-xs font-bold text-stone-600 hover:bg-cream-dark rounded-lg"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        disabled={savingInlineId === p.id}
                                        onClick={() => saveInlineEdit(p)}
                                        className="px-3 py-1.5 text-xs font-bold bg-burgundy text-white rounded-lg inline-flex items-center gap-1"
                                      >
                                        {savingInlineId === p.id ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                        )}
                                        Save
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => startInlineEdit(p)}
                                        title="Quick edit price & stock"
                                        className="px-2.5 py-1.5 text-[11px] font-bold text-burgundy bg-cream-dark hover:bg-gold/20 rounded-xl border border-gold-light transition-colors"
                                      >
                                        Price/Stock
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openEditModal(p)}
                                        title="Edit product"
                                        aria-label={`Edit ${p.name}`}
                                        className="p-2 text-burgundy hover:bg-cream-dark rounded-xl transition-all"
                                      >
                                        <Edit className="w-4 h-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeleteTarget(p)}
                                        title="Delete product"
                                        aria-label={`Delete ${p.name}`}
                                        className="p-2 text-stone-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          )}

          {activeTab === 'orders' && (
            <motion.div
              key="orders"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
            >
              <OrdersPanel
                orders={orders}
                loadingOrders={loadingOrders}
                ordersError={ordersError}
                onReload={loadOrders}
              />
            </motion.div>
          )}

          {activeTab === 'categories' && (
            <motion.div
              key="categories"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8 sm:space-y-12"
            >
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5 lg:gap-6">
                {CATEGORIES.map((cat) => (
                  <div
                    key={cat.slug}
                    className="bg-white p-4 sm:p-8 rounded-2xl sm:rounded-[32px] border border-gold-light shadow-xl shadow-burgundy/5 space-y-3 sm:space-y-6 group"
                  >
                    <div className="aspect-square rounded-xl sm:rounded-2xl overflow-hidden border border-gold-light bg-cream-dark">
                      <img
                        src={cat.image}
                        className="w-full h-full object-cover group-hover:scale-110 transition-all duration-700"
                        alt={cat.name}
                      />
                    </div>
                    <div>
                      <h3 className="font-serif font-bold text-sm sm:text-base text-burgundy">
                        {cat.name}
                      </h3>
                      <p className="text-[10px] font-black uppercase tracking-widest text-text-main/40 mt-1">
                        {cat.subcategories.length} Sub-Collections
                      </p>
                    </div>
                    <div className="pt-3 sm:pt-4 border-t border-gold-light/20">
                      <Link
                        to={`/category/${cat.slug}`}
                        className="text-[11px] sm:text-xs font-black uppercase tracking-widest text-gold flex items-center justify-between group-hover:text-burgundy transition-all"
                      >
                        View Wing <ChevronRight className="w-4 h-4" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-burgundy rounded-2xl sm:rounded-[40px] p-6 sm:p-12 text-white flex flex-col md:flex-row items-center justify-between gap-6 sm:gap-12">
                <div className="space-y-2 sm:space-y-4 max-w-xl text-center md:text-left">
                  <h2 className="text-2xl sm:text-3xl font-serif font-bold">
                    Synchronize Gallery Core
                  </h2>
                  <p className="text-xs sm:text-base text-white/60">
                    Ensure all local architectural changes (slugs, hierarchies) are perfectly synced
                    with the cloud repository.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const rows = CATEGORIES.map((cat, index) => ({
                        name: cat.name,
                        slug: cat.slug,
                        description: cat.description || '',
                        image_url: cat.image || '',
                        display_order: index,
                        is_active: true,
                      }));
                      await syncAdminCategories(rows);
                      showToast('Gallery categories synced to Supabase!');
                      await loadProducts();
                    } catch (err) {
                      showToast(
                        extractErrorMessage(err) || 'Failed to synchronize categories to Supabase',
                        'error',
                      );
                    }
                  }}
                  className="btn-secondary h-12 sm:h-16 px-8 sm:px-12 w-full md:w-auto"
                >
                  <SyncIcon className="w-5 h-5" /> Sync to Supabase
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Add/Edit Product Modal */}
      <AnimatePresence>
        {editingId && (
          <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-burgundy/60 backdrop-blur-xl"
              onClick={() => !savingProduct && setEditingId(null)}
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-4xl bg-white rounded-t-3xl sm:rounded-[36px] shadow-2xl overflow-hidden border border-gold-light"
            >
              <div className="p-4 sm:p-7 border-b border-gold-light flex justify-between items-center bg-cream/60">
                <div className="flex items-center gap-3 sm:gap-4">
                  <div className="w-10 h-10 sm:w-12 sm:h-12 bg-burgundy text-gold rounded-xl sm:rounded-2xl flex items-center justify-center">
                    <Package className="w-5 h-5 sm:w-6 sm:h-6" />
                  </div>
                  <div>
                    <h2 className="text-lg sm:text-2xl font-serif font-black text-burgundy uppercase">
                      {editingId === 'new' ? 'Add New Product' : 'Edit Product'}
                    </h2>
                    <p className="text-[11px] text-stone-500">
                      Complete catalog details sync instantly with the customer storefront.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingProduct}
                  onClick={() => setEditingId(null)}
                  aria-label="Close product editor"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-cream-dark rounded-xl transition-all"
                >
                  <X className="w-6 h-6 text-burgundy" />
                </button>
              </div>

              <form
                noValidate
                onSubmit={handleSaveProduct}
                className="p-4 sm:p-8 max-h-[82vh] overflow-y-auto no-scrollbar grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6"
              >
                {formAlert && (
                  <div className="md:col-span-2 p-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800 font-semibold">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{formAlert}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                    Product Name *
                  </label>
                  <input
                    required
                    className={`input-field ${formErrors.name ? 'border-red-500' : ''}`}
                    placeholder="e.g. Handcrafted Brass Diya Set"
                    value={formState.name}
                    onChange={(e) => {
                      setFormState({ ...formState, name: e.target.value });
                      setFormErrors((p) => ({ ...p, name: '' }));
                    }}
                  />
                  {formErrors.name && (
                    <p className="text-[11px] font-bold text-red-600">{formErrors.name}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                      Product ID / SKU *
                    </label>
                    <button
                      type="button"
                      onClick={autoGenerateSku}
                      className="text-[10px] font-black uppercase tracking-wider text-burgundy hover:text-gold transition-colors"
                    >
                      Auto-Generate SKU
                    </button>
                  </div>
                  <input
                    required
                    className={`input-field font-mono uppercase ${
                      formErrors.sku ? 'border-red-500' : ''
                    }`}
                    placeholder="e.g. GG-BRASS-001"
                    value={formState.sku}
                    onChange={(e) => {
                      setFormState({ ...formState, sku: e.target.value.toUpperCase() });
                      setFormErrors((p) => ({ ...p, sku: '' }));
                    }}
                  />
                  {formErrors.sku && (
                    <p className="text-[11px] font-bold text-red-600">{formErrors.sku}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                    Product Category *
                  </label>
                  <select
                    required
                    className={`input-field ${formErrors.categorySlug ? 'border-red-500' : ''}`}
                    value={formState.categorySlug}
                    onChange={(e) => {
                      setFormState({
                        ...formState,
                        categorySlug: e.target.value,
                        subcategorySlug: '',
                      });
                      setFormErrors((p) => ({ ...p, categorySlug: '' }));
                    }}
                  >
                    <option value="">Select Category</option>
                    {CATEGORIES.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {formErrors.categorySlug && (
                    <p className="text-[11px] font-bold text-red-600">{formErrors.categorySlug}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                    Subcategory (Optional)
                  </label>
                  <select
                    className="input-field"
                    value={formState.subcategorySlug}
                    onChange={(e) =>
                      setFormState({ ...formState, subcategorySlug: e.target.value })
                    }
                    disabled={!formState.categorySlug}
                  >
                    <option value="">All / General</option>
                    {(() => {
                      const subs =
                        CATEGORIES.find((c) => c.slug === formState.categorySlug)?.subcategories ||
                        [];
                      return subs.map((sub) => {
                        const parent = sub.parentSlug
                          ? subs.find((p) => p.slug === sub.parentSlug)
                          : undefined;
                        return (
                          <option key={sub.slug} value={sub.slug}>
                            {parent ? `${parent.name} > ${sub.name}` : sub.name}
                          </option>
                        );
                      });
                    })()}
                  </select>
                </div>

                <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-2xl bg-cream-dark/70 border border-gold-light/70">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                      Original Price / MRP (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      className={`input-field bg-white ${
                        formErrors.oldPrice ? 'border-red-500' : ''
                      }`}
                      placeholder="e.g. 1499"
                      value={formState.oldPrice}
                      onChange={(e) => {
                        setFormState({ ...formState, oldPrice: e.target.value });
                        setFormErrors((p) => ({ ...p, oldPrice: '' }));
                      }}
                    />
                    {formErrors.oldPrice && (
                      <p className="text-[11px] font-bold text-red-600">{formErrors.oldPrice}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                      Selling Price (₹) *
                    </label>
                    <input
                      required
                      type="number"
                      min={1}
                      className={`input-field bg-white ${formErrors.price ? 'border-red-500' : ''}`}
                      placeholder="e.g. 999"
                      value={formState.price}
                      onChange={(e) => {
                        setFormState({ ...formState, price: e.target.value });
                        setFormErrors((p) => ({ ...p, price: '' }));
                      }}
                    />
                    {formErrors.price && (
                      <p className="text-[11px] font-bold text-red-600">{formErrors.price}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                      Discount Percentage (Auto)
                    </label>
                    <div className="h-12 px-4 rounded-xl bg-white border border-gold-light flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-stone-600">
                        <Tag className="w-3.5 h-3.5 text-gold" /> Calculated
                      </span>
                      <span
                        className={`font-mono text-base font-black ${
                          computedDiscount > 0 ? 'text-emerald-700' : 'text-stone-400'
                        }`}
                      >
                        {computedDiscount}% OFF
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                    Available Stock Quantity *
                  </label>
                  <input
                    required
                    min={0}
                    type="number"
                    className={`input-field ${formErrors.stock ? 'border-red-500' : ''}`}
                    value={formState.stock}
                    onChange={(e) => {
                      setFormState({ ...formState, stock: e.target.value });
                      setFormErrors((p) => ({ ...p, stock: '' }));
                    }}
                  />
                  {formErrors.stock && (
                    <p className="text-[11px] font-bold text-red-600">{formErrors.stock}</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                      Product Status *
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['active', 'inactive'] as const).map((statusOption) => (
                        <button
                          key={statusOption}
                          type="button"
                          onClick={() => setFormState({ ...formState, status: statusOption })}
                          className={`h-12 rounded-xl text-xs font-black uppercase tracking-wider border transition-all ${
                            formState.status === statusOption
                              ? statusOption === 'active'
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-stone-800 text-white border-stone-800'
                              : 'bg-cream-dark text-stone-600 border-gold-light'
                          }`}
                        >
                          {statusOption}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                      Featured Product *
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {[true, false].map((featVal) => (
                        <button
                          key={String(featVal)}
                          type="button"
                          onClick={() => setFormState({ ...formState, isFeatured: featVal })}
                          className={`h-12 rounded-xl text-xs font-black uppercase tracking-wider border transition-all ${
                            formState.isFeatured === featVal
                              ? 'bg-burgundy text-gold border-burgundy'
                              : 'bg-cream-dark text-stone-600 border-gold-light'
                          }`}
                        >
                          {featVal ? 'Yes' : 'No'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="md:col-span-2 flex flex-wrap gap-6 pt-1">
                  <label className="flex items-center gap-2 text-xs font-bold text-burgundy cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.isBestseller}
                      onChange={(e) =>
                        setFormState({ ...formState, isBestseller: e.target.checked })
                      }
                      className="w-4 h-4 accent-burgundy"
                    />
                    Mark as Bestseller
                  </label>
                  <label className="flex items-center gap-2 text-xs font-bold text-burgundy cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.isPersonalized}
                      onChange={(e) =>
                        setFormState({ ...formState, isPersonalized: e.target.checked })
                      }
                      className="w-4 h-4 accent-burgundy"
                    />
                    Customizable / Personalized
                  </label>
                </div>

                <div className="md:col-span-2 space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                    Occasions (Optional Tags)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {OCCASIONS.map((occ) => (
                      <button
                        key={occ.slug}
                        type="button"
                        onClick={() => toggleTag('occasion', occ.slug)}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                          formState.occasion.includes(occ.slug)
                            ? 'bg-burgundy text-white border-burgundy'
                            : 'bg-cream-dark text-stone-700 border-gold-light'
                        }`}
                      >
                        {occ.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="md:col-span-2 space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                    Recipients (Optional Tags)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {RECIPIENTS_LIST.map((rec) => (
                      <button
                        key={rec}
                        type="button"
                        onClick={() => toggleTag('recipient', rec)}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                          formState.recipient.includes(rec)
                            ? 'bg-burgundy text-white border-burgundy'
                            : 'bg-cream-dark text-stone-700 border-gold-light'
                        }`}
                      >
                        {rec}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-text-main/60">
                    Product Description *
                  </label>
                  <textarea
                    required
                    className={`input-field h-28 py-3 resize-none ${
                      formErrors.description ? 'border-red-500' : ''
                    }`}
                    placeholder="Describe materials, dimensions, packaging, and gifting details..."
                    value={formState.description}
                    onChange={(e) => {
                      setFormState({ ...formState, description: e.target.value });
                      setFormErrors((p) => ({ ...p, description: '' }));
                    }}
                  />
                  {formErrors.description && (
                    <p className="text-[11px] font-bold text-red-600">{formErrors.description}</p>
                  )}
                </div>

                {/* Multi-Image Uploader */}
                <div className="space-y-3 md:col-span-2 p-4 sm:p-5 rounded-2xl bg-cream-dark/50 border border-gold-light">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <label className="text-[10px] font-black uppercase tracking-widest text-burgundy block">
                        Product Images ({formState.images.length} / 10) *
                      </label>
                      <p className="text-[11px] text-stone-500">
                        Upload JPG, PNG, WebP, or GIF photos (max 5 MB each) or add image URLs. The
                        first photo is the cover image.
                      </p>
                    </div>
                    <label className="h-11 px-4 bg-burgundy hover:bg-burgundy-light text-white rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-all text-xs font-bold shrink-0">
                      {uploadingImages ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin text-gold" />
                          <span>Uploading {uploadProgress}%...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4 text-gold" />
                          <span>Upload Multiple Photos</span>
                        </>
                      )}
                      <input
                        type="file"
                        multiple
                        className="hidden"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        onChange={handleImageUpload}
                        disabled={uploadingImages || formState.images.length >= 10}
                      />
                    </label>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="url"
                      placeholder="Or paste an image URL (https://...) and click Add"
                      className="input-field bg-white flex-1 h-11 text-xs"
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={handleAddImageUrl}
                      className="h-11 px-4 rounded-xl bg-white border border-gold-light hover:border-burgundy text-burgundy text-xs font-bold shrink-0"
                    >
                      + Add URL
                    </button>
                  </div>

                  {formErrors.images && (
                    <p className="text-[11px] font-bold text-red-600">{formErrors.images}</p>
                  )}

                  {formState.images.length > 0 && (
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 pt-2">
                      {formState.images.map((url, idx) => (
                        <div
                          key={`${url}-${idx}`}
                          className="relative group aspect-square rounded-xl overflow-hidden border-2 border-gold-light bg-white"
                        >
                          <img src={url} alt="" className="w-full h-full object-cover" />
                          {idx === 0 && (
                            <span className="absolute top-1 left-1 bg-burgundy text-gold text-[9px] font-black uppercase px-1.5 py-0.5 rounded">
                              Cover
                            </span>
                          )}
                          <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => makePrimaryImage(idx)}
                                className="px-1.5 py-0.5 bg-white/95 text-burgundy text-[9px] font-bold rounded shadow"
                              >
                                Cover
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => removeImageAt(idx)}
                              aria-label="Remove image"
                              className="ml-auto p-1 bg-red-600 text-white rounded shadow"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="md:col-span-2 flex items-center justify-end gap-3 pt-4 border-t border-gold-light/50">
                  <button
                    type="button"
                    disabled={savingProduct}
                    onClick={() => setEditingId(null)}
                    className="h-12 px-6 rounded-xl border border-gold-light bg-cream-dark text-burgundy text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingProduct || uploadingImages}
                    className="btn-primary h-12 px-8 text-xs font-black uppercase tracking-widest"
                  >
                    {savingProduct ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Saving...
                      </>
                    ) : editingId === 'new' ? (
                      'Publish Product'
                    ) : (
                      'Save Changes'
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deleteTarget && (
          <div className="fixed inset-0 z-[210] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-burgundy/60 backdrop-blur-md"
              onClick={() => !deletingProduct && setDeleteTarget(null)}
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-md bg-white rounded-3xl border border-gold-light p-6 sm:p-8 shadow-2xl space-y-5"
            >
              <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center">
                <Trash2 className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xl font-serif font-black text-burgundy">Delete Product?</h3>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  Are you sure you want to permanently remove{' '}
                  <strong className="text-burgundy">{deleteTarget.name}</strong>{' '}
                  <span className="font-mono text-xs">(SKU: {deleteTarget.sku})</span> from your
                  store catalog? This action cannot be undone.
                </p>
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={deletingProduct}
                  onClick={() => setDeleteTarget(null)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-gold-light bg-cream-dark text-burgundy text-xs font-bold hover:bg-gold/15"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingProduct}
                  onClick={confirmDelete}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {deletingProduct ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  Delete Product
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Bulk Import Modal */}
      <AnimatePresence>
        {bulkModalOpen && (
          <div className="fixed inset-0 z-[205] flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-burgundy/60 backdrop-blur-xl"
              onClick={() => !importingBulk && setBulkModalOpen(false)}
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-4xl bg-white rounded-t-3xl sm:rounded-[36px] shadow-2xl overflow-hidden border border-gold-light"
            >
              <div className="p-4 sm:p-7 border-b border-gold-light flex justify-between items-center bg-cream/60">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-burgundy text-gold flex items-center justify-center">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg sm:text-2xl font-serif font-black text-burgundy uppercase">
                      Bulk Import Products
                    </h2>
                    <p className="text-[11px] text-stone-500">
                      Upload a .CSV or .XLSX spreadsheet (max 3 MB, up to 500 rows) to add multiple
                      products cleanly.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={importingBulk}
                  onClick={() => setBulkModalOpen(false)}
                  aria-label="Close bulk import modal"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-cream-dark rounded-xl"
                >
                  <X className="w-6 h-6 text-burgundy" />
                </button>
              </div>

              <div className="p-4 sm:p-8 max-h-[80vh] overflow-y-auto space-y-6">
                <div className="p-4 rounded-2xl bg-cream-dark border border-gold-light flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-black uppercase tracking-wider text-burgundy">
                      1. Download Ready-to-Use Template
                    </p>
                    <p className="text-[11px] text-stone-600">
                      Includes required headers: Product Name, SKU, Category, Description, MRP,
                      Selling Price, Stock, Status, Featured, Image URLs.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => downloadBulkTemplate('csv')}
                      className="h-10 px-3.5 rounded-xl bg-white border border-gold-light hover:border-burgundy text-burgundy text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-gold" /> CSV Template
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBulkTemplate('xlsx')}
                      className="h-10 px-3.5 rounded-xl bg-white border border-gold-light hover:border-burgundy text-burgundy text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-gold" /> Excel (.xlsx)
                    </button>
                  </div>
                </div>

                <label className="block border-2 border-dashed border-gold-light hover:border-burgundy rounded-2xl p-6 sm:p-8 text-center cursor-pointer bg-cream/40 hover:bg-cream-dark/50 transition-all">
                  {parsingBulk ? (
                    <Loader2 className="w-8 h-8 animate-spin text-burgundy mx-auto" />
                  ) : (
                    <Upload className="w-8 h-8 text-gold mx-auto" />
                  )}
                  <p className="text-sm font-bold text-burgundy mt-2">
                    {bulkFileName
                      ? `Selected: ${bulkFileName}`
                      : 'Click to upload CSV or Excel (.xlsx) file (max 3 MB, up to 500 rows)'}
                  </p>
                  <p className="text-xs text-stone-500 mt-1">
                    Duplicate SKUs and invalid prices/stock are flagged automatically before import.
                  </p>
                  <input
                    type="file"
                    accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={handleBulkFileChange}
                    className="hidden"
                  />
                </label>

                {bulkRows.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-black uppercase tracking-widest text-burgundy">
                        Validation Preview ({bulkRows.filter((r) => r.isValid).length} Valid /{' '}
                        {bulkRows.length} Total)
                      </h3>
                      <span className="text-[11px] text-stone-500">
                        Only valid rows will be imported.
                      </span>
                    </div>

                    <div className="border border-gold-light rounded-2xl overflow-hidden max-h-64 overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-cream-dark text-[10px] font-black uppercase text-stone-500 sticky top-0">
                          <tr>
                            <th className="px-3 py-2.5">Row</th>
                            <th className="px-3 py-2.5">Name</th>
                            <th className="px-3 py-2.5">SKU</th>
                            <th className="px-3 py-2.5">Price / MRP</th>
                            <th className="px-3 py-2.5">Stock</th>
                            <th className="px-3 py-2.5">Validation</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gold-light/30">
                          {bulkRows.map((r) => (
                            <tr key={r.rowNumber} className={r.isValid ? 'bg-white' : 'bg-red-50/60'}>
                              <td className="px-3 py-2 font-mono text-stone-500">
                                #{r.rowNumber}
                              </td>
                              <td className="px-3 py-2 font-bold text-burgundy max-w-[180px] truncate">
                                {r.rawName}
                              </td>
                              <td className="px-3 py-2 font-mono">{r.rawSku}</td>
                              <td className="px-3 py-2 font-mono">
                                {r.input
                                  ? `${formatINR(r.input.price)}${
                                      r.input.oldPrice ? ` / MRP ${formatINR(r.input.oldPrice)}` : ''
                                    }`
                                  : '—'}
                              </td>
                              <td className="px-3 py-2 font-mono">
                                {r.input ? r.input.stock : '—'}
                              </td>
                              <td className="px-3 py-2">
                                {r.isValid ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                                  </span>
                                ) : (
                                  <span className="inline-flex items-start gap-1 text-red-700 font-semibold">
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                    <span>{r.errors.join(' • ')}</span>
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex justify-end gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBulkRows([]);
                          setBulkFileName('');
                        }}
                        className="h-11 px-4 rounded-xl border border-gold-light bg-cream-dark text-burgundy text-xs font-bold"
                      >
                        Clear Preview
                      </button>
                      <button
                        type="button"
                        disabled={
                          importingBulk || bulkRows.filter((r) => r.isValid).length === 0
                        }
                        onClick={handleConfirmBulkImport}
                        className="btn-primary h-11 px-6 text-xs inline-flex items-center gap-2 disabled:opacity-50"
                      >
                        {importingBulk ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Importing...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              Import {bulkRows.filter((r) => r.isValid).length} Valid Products
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
