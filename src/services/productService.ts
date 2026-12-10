import { collection, doc, getDocs, query, setDoc, where } from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { CATALOG_ADDITIONS } from '../data/catalogAdditions';
import { CATEGORIES } from '../data/storeConfig';
import { auth, db } from '../lib/firebase';
import { getSupabaseClient, getSupabaseProjectUrl } from '../lib/supabase';
import { BulkImportRow, Product, ProductInput } from '../types/store';
import {
  getDiscountPercent,
  getProductImages,
  normalizeSku,
} from '../utils/formatters';

export interface SupabaseProductRow {
  id: string;
  name?: string | null;
  sku?: string | null;
  sku_normalized?: string | null;
  description?: string | null;
  price?: number | string | null;
  old_price?: number | string | null;
  discount?: number | string | null;
  category?: string | null;
  category_slug?: string | null;
  subcategory_slug?: string | null;
  occasion?: unknown;
  recipient?: unknown;
  tags?: unknown;
  image?: string | null;
  images?: unknown;
  stock?: number | string | null;
  status?: string | null;
  is_featured?: boolean | null;
  is_bestseller?: boolean | null;
  is_personalized?: boolean | null;
  rating?: number | string | null;
  review_count?: number | string | null;
  specifications?: Record<string, string> | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function parseJsonStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? '').trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
      }
    } catch {
      return trimmed
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
  }
  return [];
}

export function mapSupabaseProduct(row: SupabaseProductRow): Product {
  const id = String(row.id || '').trim();
  const parsedImages = parseJsonStringArray(row.images);
  const images = getProductImages({
    image: row.image || undefined,
    images: parsedImages,
  });
  const price = Number(row.price) || 0;
  const oldPriceNum =
    row.old_price !== undefined && row.old_price !== null && row.old_price !== ''
      ? Number(row.old_price)
      : undefined;
  const oldPrice = oldPriceNum && Number.isFinite(oldPriceNum) && oldPriceNum > 0 ? oldPriceNum : undefined;
  const discountNum =
    row.discount !== undefined && row.discount !== null && row.discount !== ''
      ? Number(row.discount)
      : NaN;
  const discount = Number.isFinite(discountNum) ? discountNum : getDiscountPercent(price, oldPrice);
  const sku = String(row.sku || `GG-${id.slice(0, 6).toUpperCase()}`).trim();
  const ratingNum = Number(row.rating);
  const reviewCountNum = Number(row.review_count);
  const specifications =
    row.specifications && typeof row.specifications === 'object' && !Array.isArray(row.specifications)
      ? row.specifications
      : undefined;

  return {
    id,
    name: String(row.name || 'Untitled Gift').trim(),
    sku,
    skuNormalized: String(row.sku_normalized || normalizeSku(sku)).trim(),
    description: String(row.description || ''),
    price,
    ...(oldPrice ? { oldPrice } : {}),
    discount,
    category: String(row.category || ''),
    categorySlug: String(row.category_slug || ''),
    subcategorySlug: String(row.subcategory_slug || ''),
    occasion: parseJsonStringArray(row.occasion),
    recipient: parseJsonStringArray(row.recipient),
    tags: parseJsonStringArray(row.tags),
    image: images[0] || '',
    images,
    additionalImages: images.slice(1),
    isBestseller: Boolean(row.is_bestseller),
    isFeatured: Boolean(row.is_featured),
    isPersonalized: Boolean(row.is_personalized),
    rating: Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum : 5,
    reviewCount: Number.isFinite(reviewCountNum) && reviewCountNum >= 0 ? Math.floor(reviewCountNum) : 0,
    stock: Math.max(0, Math.floor(Number(row.stock) || 0)),
    status: row.status === 'inactive' ? 'inactive' : 'active',
    ...(specifications ? { specifications } : {}),
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

function isSupabasePermissionError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return error.code === '42501' || msg.includes('permission denied') || msg.includes('row-level security');
}

async function fetchActiveProductsViaApi(): Promise<SupabaseProductRow[]> {
  const res = await fetch('/api/supabase/products', { method: 'GET' });
  const payload = (await res.json().catch(() => ({}))) as {
    products?: SupabaseProductRow[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error || 'Failed to load products from Supabase.');
  }
  return Array.isArray(payload.products) ? payload.products : [];
}

async function fetchProductByIdViaApi(
  id: string,
  includeInactive = false
): Promise<SupabaseProductRow | null> {
  const res = await fetch(`/api/supabase/products/${encodeURIComponent(id)}`, { method: 'GET' });
  const payload = (await res.json().catch(() => ({}))) as {
    product?: SupabaseProductRow | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error || 'Failed to load product details from Supabase.');
  }
  if (payload.product) return payload.product;

  if (includeInactive && auth.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      const adminRes = await fetch('/api/admin/supabase/products', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (adminRes.ok) {
        const adminPayload = (await adminRes.json().catch(() => ({}))) as {
          products?: SupabaseProductRow[];
        };
        const match = (adminPayload.products || []).find((row) => String(row.id) === id);
        if (match) return match;
      }
    } catch {
      // Fall through and return null if admin lookup is unavailable
    }
  }

  return null;
}

function mergeCatalogAdditions(supabaseProducts: Product[], activeOnly: boolean): Product[] {
  const existingIds = new Set(supabaseProducts.map((p) => p.id));
  const existingSkus = new Set(supabaseProducts.map((p) => p.skuNormalized).filter(Boolean));
  const extras = CATALOG_ADDITIONS.filter((item) => {
    if (activeOnly && item.status !== 'active') return false;
    if (existingIds.has(item.id)) return false;
    if (item.skuNormalized && existingSkus.has(item.skuNormalized)) return false;
    return true;
  });
  return [...extras, ...supabaseProducts];
}

export async function fetchActiveProductsFromSupabase(): Promise<Product[]> {
  let rows: SupabaseProductRow[] = [];
  let triedApiFallback = false;
  let alreadyLogged = false;

  try {
    const client = await getSupabaseClient();
    const { data, error } = await client
      .from('products')
      .select('*')
      .eq('status', 'active')
      .order('created_at', { ascending: false });

    if (error) {
      alreadyLogged = true;
      console.warn('[Supabase] Active products fetch failed:', {
        url: getSupabaseProjectUrl(),
        error,
      });
      if (isSupabasePermissionError(error)) {
        triedApiFallback = true;
        rows = await fetchActiveProductsViaApi();
      } else {
        throw new Error(error.message || 'Failed to load products from Supabase.');
      }
    } else {
      rows = (data || []) as SupabaseProductRow[];
    }
  } catch (err) {
    if (!triedApiFallback && err instanceof Error && isSupabasePermissionError({ message: err.message })) {
      rows = await fetchActiveProductsViaApi();
    } else {
      if (!alreadyLogged) {
        console.warn('[Supabase] Active products fetch failed:', {
          url: getSupabaseProjectUrl(),
          error: err,
        });
      }
      throw err;
    }
  }

  const mapped = rows
    .map((row) => mapSupabaseProduct(row))
    .filter((p) => p.categorySlug !== 'flowers-cakes');

  return mergeCatalogAdditions(mapped, true);
}

export async function fetchProductByIdFromSupabase(
  id: string,
  includeInactive = false
): Promise<Product | null> {
  const client = await getSupabaseClient();
  let req = client.from('products').select('*').eq('id', id);
  if (!includeInactive) {
    req = req.eq('status', 'active');
  }
  const { data, error } = await req.maybeSingle();

  if (error) {
    console.warn('[Supabase] Product detail fetch failed:', {
      url: getSupabaseProjectUrl(),
      productId: id,
      error,
    });
    if (isSupabasePermissionError(error)) {
      const fallbackRow = await fetchProductByIdViaApi(id, includeInactive);
      if (fallbackRow) return mapSupabaseProduct(fallbackRow);
      return (
        CATALOG_ADDITIONS.find(
          (item) => item.id === id && (includeInactive || item.status === 'active')
        ) || null
      );
    }
    throw new Error(error.message || 'Failed to load product details from Supabase.');
  }
  if (!data) {
    return (
      CATALOG_ADDITIONS.find(
        (item) => item.id === id && (includeInactive || item.status === 'active')
      ) || null
    );
  }
  return mapSupabaseProduct(data as SupabaseProductRow);
}

const MEDIA_COLLECTION = 'productMedia';

export function isValidImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.length <= 450_000;
  }
  if (trimmed.length > 2048) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateProductInput(input: ProductInput): {
  valid: boolean;
  errors: Record<string, string>;
  firstError?: string;
} {
  const errors: Record<string, string> = {};
  const name = (input.name || '').trim();
  if (name.length < 3 || name.length > 150) {
    errors.name = 'Product name must be between 3 and 150 characters.';
  }

  const sku = (input.sku || '').trim();
  if (sku.length < 2 || sku.length > 64) {
    errors.sku = 'Product ID / SKU must be 2–64 characters.';
  } else if (!/^[a-zA-Z0-9._\-/\s]+$/.test(sku)) {
    errors.sku = 'SKU may only contain letters, numbers, hyphens, underscores, dots, or slashes.';
  }

  if (!CATEGORIES.find((c) => c.slug === input.categorySlug)) {
    errors.categorySlug = 'Please select a valid product category.';
  }

  const desc = (input.description || '').trim();
  if (desc.length < 10 || desc.length > 3000) {
    errors.description = 'Description must be between 10 and 3000 characters.';
  }

  const price = Number(input.price);
  if (!Number.isFinite(price) || price < 1 || price > 10000000) {
    errors.price = 'Selling price must be at least ₹1.';
  }

  if (input.oldPrice !== undefined && input.oldPrice !== null && String(input.oldPrice) !== '') {
    const oldPrice = Number(input.oldPrice);
    if (!Number.isFinite(oldPrice) || oldPrice < price) {
      errors.oldPrice = 'Original Price / MRP must be greater than or equal to Selling Price.';
    } else if (oldPrice > 10000000) {
      errors.oldPrice = 'Original Price / MRP cannot exceed ₹1,00,00,000.';
    }
  }

  const stock = Number(input.stock);
  if (!Number.isFinite(stock) || stock < 0 || !Number.isInteger(stock) || stock > 1000000) {
    errors.stock = 'Stock quantity must be a whole number (0 or greater).';
  }

  if (input.status !== 'active' && input.status !== 'inactive') {
    errors.status = 'Status must be Active or Inactive.';
  }

  const images = (input.images || []).map((u) => u.trim()).filter(Boolean);
  if (images.length === 0) {
    errors.images = 'Please upload or add at least one product image.';
  } else if (images.length > 10) {
    errors.images = 'You can attach up to 10 images per product.';
  } else if (images.some((u) => !isValidImageUrl(u))) {
    errors.images = 'One or more image URLs are invalid. Use uploaded cloud URLs or https:// links.';
  }

  const keys = Object.keys(errors);
  return {
    valid: keys.length === 0,
    errors,
    firstError: keys.length > 0 ? errors[keys[0]] : undefined,
  };
}

function generateProductId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `prod_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `prod_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function formatSupabaseProductWriteError(
  error: { code?: string; message?: string; details?: string; hint?: string } | null | undefined,
  action: string
): Error {
  const code = error?.code || '';
  const msg = error?.message || `Failed to ${action} in Supabase.`;
  const lower = msg.toLowerCase();

  if (code === '23505' || lower.includes('duplicate key')) {
    return new Error('A product with this SKU already exists in Supabase. Please use a unique SKU.');
  }
  if (code === '42501' || lower.includes('permission denied') || lower.includes('row-level security')) {
    return new Error(
      `Supabase blocked this action (${action}) due to RLS or table permissions. Make sure your signed-in admin account has write permissions/RLS policy on public.products. (${msg})`
    );
  }
  if (code === '23514' || lower.includes('check constraint')) {
    return new Error(`Validation failed in Supabase (${action}): ${msg}`);
  }
  return new Error(`Supabase error (${action}): ${msg}`);
}

function buildSupabaseProductRow(id: string, input: ProductInput, isCreate = false): SupabaseProductRow {
  const category = CATEGORIES.find((c) => c.slug === input.categorySlug);
  const price = Math.round(Number(input.price) * 100) / 100;
  const oldPriceRaw =
    input.oldPrice !== undefined && input.oldPrice !== null && Number(input.oldPrice) > 0
      ? Math.round(Number(input.oldPrice) * 100) / 100
      : null;
  const oldPrice = oldPriceRaw !== null && oldPriceRaw >= price ? oldPriceRaw : null;
  const discount = getDiscountPercent(price, oldPrice ?? undefined);
  const images = Array.from(new Set((input.images || []).map((u) => u.trim()).filter(Boolean))).slice(0, 10);
  const sku = input.sku.trim();
  const now = new Date().toISOString();
  const occasion = Array.isArray(input.occasion)
    ? input.occasion.map((v) => String(v || '').trim()).filter(Boolean)
    : [];
  const recipient = Array.isArray(input.recipient)
    ? input.recipient.map((v) => String(v || '').trim()).filter(Boolean)
    : [];
  const ratingVal =
    typeof input.rating === 'number' && Number.isFinite(input.rating)
      ? Math.min(5, Math.max(0, Math.round(input.rating * 100) / 100))
      : 5;
  const reviewCountVal =
    typeof input.reviewCount === 'number' && Number.isFinite(input.reviewCount)
      ? Math.max(0, Math.floor(input.reviewCount))
      : 0;

  return {
    id,
    name: input.name.trim(),
    sku,
    sku_normalized: normalizeSku(sku),
    description: input.description.trim(),
    price,
    old_price: oldPrice,
    discount,
    category: category?.name || '',
    category_slug: input.categorySlug,
    subcategory_slug: (input.subcategorySlug || '').trim(),
    occasion,
    recipient,
    image: images[0] || '',
    images,
    stock: Math.max(0, Math.floor(Number(input.stock) || 0)),
    status: input.status === 'inactive' ? 'inactive' : 'active',
    is_featured: Boolean(input.isFeatured),
    is_bestseller: Boolean(input.isBestseller),
    is_personalized: Boolean(input.isPersonalized),
    rating: ratingVal,
    review_count: reviewCountVal,
    created_at: isCreate ? now : input.createdAt || now,
    updated_at: now,
  };
}

export async function isSkuDuplicate(sku: string, excludeId?: string): Promise<boolean> {
  const normalized = normalizeSku(sku);
  if (!normalized) return false;

  const client = await getSupabaseClient();
  const { data, error } = await client
    .from('products')
    .select('id')
    .eq('sku_normalized', normalized)
    .limit(5);

  if (error) {
    console.warn('[Supabase] SKU duplicate check failed:', {
      url: getSupabaseProjectUrl(),
      error,
    });
    throw formatSupabaseProductWriteError(error, 'check duplicate SKU');
  }

  return (data || []).some((row) => String(row.id) !== excludeId);
}

function compressImageToDataUrl(
  file: File,
  maxBytes = 280_000,
  maxDim = 960
): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Failed to read image "${file.name}".`));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(`Unsupported or corrupted image file "${file.name}".`));
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas rendering context unavailable.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const mimeType = 'image/jpeg';
        let quality = 0.8;
        let dataUrl = canvas.toDataURL(mimeType, quality);
        while (dataUrl.length > maxBytes && quality > 0.32) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL(mimeType, quality);
        }
        if (dataUrl.length > 420_000) {
          reject(new Error(`Image "${file.name}" is too large even after compression. Please use a smaller image or an https:// URL.`));
        } else {
          resolve({ dataUrl, mimeType });
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

async function uploadToMediaOrDataUrl(file: File, skuFolder: string): Promise<string> {
  const { dataUrl, mimeType } = await compressImageToDataUrl(file);
  if (auth.currentUser) {
    const mediaId = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180);
    try {
      await setDoc(doc(db, MEDIA_COLLECTION, mediaId), {
        id: mediaId,
        dataUrl,
        mimeType,
        fileName: safeName,
        skuFolder: skuFolder.slice(0, 80),
        uploadedBy: auth.currentUser.uid,
        createdAt: new Date().toISOString(),
      });
      return `/api/media/${mediaId}`;
    } catch {
      // Fall back to compressed inline image data URL when Firestore media is unavailable
    }
  }
  return dataUrl;
}

export async function uploadProductImages(
  files: File[],
  sku: string,
  onProgress?: (pct: number) => void
): Promise<string[]> {
  if (!files || files.length === 0) return [];
  const skuFolder = normalizeSku(sku || 'CATALOG').replace(/[^A-Z0-9_-]/g, '') || 'CATALOG';
  const urls: string[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (onProgress) {
      onProgress(Math.min(95, Math.round(((i + 0.35) / files.length) * 100)));
    }
    const mediaUrl = await uploadToMediaOrDataUrl(file, skuFolder);
    urls.push(mediaUrl);
    if (onProgress) {
      onProgress(Math.min(99, Math.round(((i + 1) / files.length) * 100)));
    }
  }

  onProgress?.(100);
  return urls;
}

export function subscribeActiveProducts(
  onData: (products: Product[]) => void,
  onError?: (error: Error) => void
) {
  let cancelled = false;

  fetchActiveProductsFromSupabase()
    .then((list) => {
      if (!cancelled) onData(list);
    })
    .catch((err) => {
      const error =
        err instanceof Error ? err : new Error(String(err || 'Failed to load products from Supabase.'));
      if (!cancelled) {
        if (onError) {
          onError(error);
        } else {
          console.warn('Supabase active products fetch warning:', error.message);
        }
      }
    });

  return () => {
    cancelled = true;
  };
}

export async function fetchAllProductsFromSupabase(): Promise<Product[]> {
  const client = await getSupabaseClient();
  const { data, error } = await client
    .from('products')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('[Supabase Admin] Fetch all products failed:', {
      url: getSupabaseProjectUrl(),
      error,
    });
    throw formatSupabaseProductWriteError(error, 'load products');
  }

  const mapped = ((data || []) as SupabaseProductRow[])
    .map((row) => mapSupabaseProduct(row))
    .filter((p) => p.categorySlug !== 'flowers-cakes');

  return mergeCatalogAdditions(mapped, false);
}

export function subscribeAllProducts(
  onData: (products: Product[]) => void,
  onError?: (error: Error) => void
) {
  let cancelled = false;

  fetchAllProductsFromSupabase()
    .then((list) => {
      if (!cancelled) onData(list);
    })
    .catch((err) => {
      const error =
        err instanceof Error ? err : new Error(String(err || 'Failed to load products from Supabase.'));
      if (!cancelled) onError?.(error);
    });

  return () => {
    cancelled = true;
  };
}

export async function createProduct(
  input: ProductInput,
  options?: { skipDuplicateCheck?: boolean }
): Promise<Product> {
  const check = validateProductInput(input);
  if (!check.valid) throw new Error(check.firstError || 'Invalid product details.');

  if (!options?.skipDuplicateCheck && (await isSkuDuplicate(input.sku))) {
    throw new Error(`A product with SKU "${input.sku.trim()}" already exists.`);
  }

  const id = generateProductId();
  const row = buildSupabaseProductRow(id, input, true);
  const client = await getSupabaseClient();

  const { data, error } = await client
    .from('products')
    .insert(row)
    .select('*')
    .single();

  if (error) {
    console.warn('[Supabase Admin] Create product failed:', {
      url: getSupabaseProjectUrl(),
      error,
    });
    throw formatSupabaseProductWriteError(error, 'create product');
  }

  return mapSupabaseProduct((data || row) as SupabaseProductRow);
}

export async function updateProduct(
  id: string,
  input: ProductInput,
  options?: { skipDuplicateCheck?: boolean }
): Promise<Product> {
  const check = validateProductInput(input);
  if (!check.valid) throw new Error(check.firstError || 'Invalid product details.');

  if (!options?.skipDuplicateCheck && (await isSkuDuplicate(input.sku, id))) {
    throw new Error(`Another product already uses SKU "${input.sku.trim()}".`);
  }

  const row = buildSupabaseProductRow(id, input, false);
  const { id: _ignoreId, created_at: _ignoreCreatedAt, ...updateFields } = row;
  const client = await getSupabaseClient();

  const { data, error } = await client
    .from('products')
    .update(updateFields)
    .eq('id', id)
    .select('*')
    .maybeSingle();

  if (error) {
    console.warn('[Supabase Admin] Update product failed:', {
      url: getSupabaseProjectUrl(),
      productId: id,
      error,
    });
    throw formatSupabaseProductWriteError(error, 'update product');
  }

  if (!data) {
    throw new Error(
      'No product row was updated in Supabase. Verify your signed-in admin account has UPDATE permission on public.products.'
    );
  }

  return mapSupabaseProduct(data as SupabaseProductRow);
}

export async function patchProductFields(
  id: string,
  fields: Partial<{
    price: number;
    old_price: number | null;
    discount: number;
    stock: number;
    status: 'active' | 'inactive';
    is_featured: boolean;
    is_bestseller: boolean;
    is_personalized: boolean;
  }>
): Promise<Product> {
  const client = await getSupabaseClient();
  const { data, error } = await client
    .from('products')
    .update({
      ...fields,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .maybeSingle();

  if (error) {
    console.warn('[Supabase Admin] Patch product failed:', {
      url: getSupabaseProjectUrl(),
      productId: id,
      error,
    });
    throw formatSupabaseProductWriteError(error, 'update product');
  }

  if (!data) {
    throw new Error(
      'Unable to save changes to Supabase. Verify your signed-in admin account has UPDATE permission on public.products.'
    );
  }

  return mapSupabaseProduct(data as SupabaseProductRow);
}

export async function deleteProduct(id: string): Promise<void> {
  const client = await getSupabaseClient();
  const { data, error } = await client
    .from('products')
    .delete()
    .eq('id', id)
    .select('id');

  if (error) {
    console.warn('[Supabase Admin] Delete product failed:', {
      url: getSupabaseProjectUrl(),
      productId: id,
      error,
    });
    throw formatSupabaseProductWriteError(error, 'delete product');
  }

  if (!data || data.length === 0) {
    throw new Error(
      'Product was not deleted in Supabase. Verify your signed-in admin account has DELETE permission on public.products.'
    );
  }
}

export async function deleteProductsByIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const client = await getSupabaseClient();
  const { error } = await client.from('products').delete().in('id', ids);

  if (error) {
    console.warn('[Supabase Admin] Clear products failed:', {
      url: getSupabaseProjectUrl(),
      error,
    });
    throw formatSupabaseProductWriteError(error, 'delete products');
  }
}

function matchCategorySlug(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('book') || clean.includes('stationar') || clean.includes('stationer')) {
    return 'books-stationery';
  }
  if (clean.includes('kitchen') || clean.includes('dining') || clean.includes('hydration') || clean.includes('bottle')) {
    return 'kitchen-dining';
  }
  const bySlug = CATEGORIES.find((c) => c.slug.toLowerCase() === clean);
  if (bySlug) return bySlug.slug;
  const byName = CATEGORIES.find((c) => c.name.toLowerCase() === clean);
  if (byName) return byName.slug;
  const partial = CATEGORIES.find(
    (c) => c.name.toLowerCase().includes(clean) || clean.includes(c.slug.replace(/-/g, ' '))
  );
  return partial ? partial.slug : '';
}

function parseBoolField(val: unknown, fallback: boolean): boolean {
  if (typeof val === 'boolean') return val;
  const str = String(val ?? '').trim().toLowerCase();
  return str ? ['yes', 'true', '1', 'y', 'featured', 'active'].includes(str) : fallback;
}

function pickRowValue(row: Record<string, unknown>, keys: string[]): string {
  const entries = Object.entries(row);
  for (const k of keys) {
    const target = k.toLowerCase().replace(/[^a-z0-9]/g, '');
    const found = entries.find(([col]) => col.toLowerCase().replace(/[^a-z0-9]/g, '') === target);
    if (found && found[1] !== undefined && found[1] !== null && String(found[1]).trim() !== '') {
      return String(found[1]).trim();
    }
  }
  return '';
}

export async function parseBulkProductsFile(
  file: File,
  existingProducts: Product[]
): Promise<BulkImportRow[]> {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('The uploaded file contains no worksheets.');

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], {
    defval: '',
  });
  if (rows.length === 0) throw new Error('No product rows found in the uploaded file.');

  const existingSkus = new Set(existingProducts.map((p) => normalizeSku(p.sku)));
  const seenSkus = new Set<string>();

  return rows.map((row, idx) => {
    const rowNumber = idx + 2;
    const name = pickRowValue(row, ['Product Name', 'Name', 'Title', 'product_name']);
    const sku = pickRowValue(row, ['SKU', 'Product ID', 'Product ID / SKU', 'ProductCode', 'sku']);
    const rawCategory = pickRowValue(row, [
      'Category',
      'Product Category',
      'Category Slug',
      'category_slug',
    ]);
    const subcategorySlug = pickRowValue(row, [
      'Subcategory',
      'Subcategory Slug',
      'subcategory_slug',
    ]);
    const description = pickRowValue(row, ['Description', 'Product Description', 'description']);
    const rawImages = pickRowValue(row, [
      'Images',
      'Image URL',
      'Image URLs',
      'Product Image',
      'image',
    ]);
    const rawOldPrice = pickRowValue(row, ['MRP', 'Original Price', 'Original Price / MRP', 'oldPrice']);
    const rawPrice = pickRowValue(row, ['Selling Price', 'Price', 'selling_price']);
    const rawStock = pickRowValue(row, [
      'Stock',
      'Available Stock Quantity',
      'Stock Quantity',
      'Quantity',
    ]);
    const rawStatus = pickRowValue(row, ['Status', 'Product Status']);
    const rawFeatured = pickRowValue(row, ['Featured', 'Featured Product', 'isFeatured']);

    const errors: string[] = [];
    const categorySlug = matchCategorySlug(rawCategory);
    if (!categorySlug) {
      errors.push(`Unknown category "${rawCategory || 'empty'}"`);
    }

    const images = rawImages
      .split(/[,|\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    const price = Number(rawPrice);
    const oldPrice = rawOldPrice ? Number(rawOldPrice) : undefined;
    const stock = rawStock === '' ? 0 : Number(rawStock);
    const status = rawStatus.toLowerCase() === 'inactive' ? 'inactive' : 'active';
    const isFeatured = parseBoolField(rawFeatured, false);

    const normSku = normalizeSku(sku);
    if (normSku) {
      if (existingSkus.has(normSku)) {
        errors.push(`Duplicate SKU "${sku}" already exists in catalog`);
      } else if (seenSkus.has(normSku)) {
        errors.push(`Duplicate SKU "${sku}" repeated in uploaded file`);
      } else {
        seenSkus.add(normSku);
      }
    }

    const input: ProductInput = {
      name,
      sku,
      description,
      price,
      oldPrice,
      categorySlug,
      subcategorySlug,
      images,
      stock,
      status,
      isFeatured,
    };

    const validation = validateProductInput(input);
    if (!validation.valid) {
      for (const msg of Object.values(validation.errors)) {
        if (!errors.includes(msg)) errors.push(msg);
      }
    }

    return {
      rowNumber,
      rawName: name || '(Missing name)',
      rawSku: sku || '(Missing SKU)',
      rawCategory: rawCategory || '(Missing)',
      input: errors.length === 0 ? input : undefined,
      errors,
      isValid: errors.length === 0,
    };
  });
}

export async function bulkCreateProducts(inputs: ProductInput[]): Promise<Product[]> {
  if (inputs.length === 0) return [];
  const client = await getSupabaseClient();
  const createdProducts: Product[] = [];

  for (let i = 0; i < inputs.length; i += 100) {
    const chunk = inputs.slice(i, i + 100);
    const rows = chunk.map((item) => buildSupabaseProductRow(generateProductId(), item, true));
    const { data, error } = await client
      .from('products')
      .insert(rows)
      .select('*');

    if (error) {
      console.warn('[Supabase Admin] Bulk insert products failed:', {
        url: getSupabaseProjectUrl(),
        error,
      });
      throw formatSupabaseProductWriteError(error, 'bulk import products');
    }

    const mapped = ((data || rows) as SupabaseProductRow[]).map((r) => mapSupabaseProduct(r));
    createdProducts.push(...mapped);
  }

  return createdProducts;
}

export interface SyncProductsResult {
  syncedCount: number;
  totalFound: number;
  batchesCompleted: number;
  firestoreCount: number;
  currentCount: number;
}

interface StrictSupabaseProductUpsertRow {
  id: string;
  name: string;
  sku: string;
  sku_normalized: string;
  description: string;
  price: number;
  old_price: number;
  discount: number;
  category: string;
  category_slug: string;
  subcategory_slug: string;
  occasion: string[];
  recipient: string[];
  image: string;
  images: string[];
  stock: number;
  status: 'active' | 'inactive';
  is_featured: boolean;
  is_bestseller: boolean;
  is_personalized: boolean;
  rating: number;
  review_count: number;
  created_at: string;
  updated_at: string;
}

function toIsoTimestamp(value: unknown, fallbackIso: string): string {
  if (!value) return fallbackIso;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallbackIso;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? fallbackIso : parsed.toISOString();
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? fallbackIso : value.toISOString();
  }
  if (typeof value === 'object') {
    const maybeTs = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      try {
        const d = maybeTs.toDate();
        if (d instanceof Date && !Number.isNaN(d.getTime())) {
          return d.toISOString();
        }
      } catch {
        return fallbackIso;
      }
    }
    if (typeof maybeTs.seconds === 'number' && Number.isFinite(maybeTs.seconds)) {
      const d = new Date(maybeTs.seconds * 1000);
      return Number.isNaN(d.getTime()) ? fallbackIso : d.toISOString();
    }
  }
  return fallbackIso;
}

function toFiniteNonNegativeNumber(value: unknown, fallback = 0): number {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num;
}

function buildStrictUpsertRow(
  raw: Record<string, unknown>,
  usedNormalizedSkus: Set<string>,
  nowIso: string
): StrictSupabaseProductUpsertRow {
  const id = String(raw.id ?? '').trim() || generateProductId();
  const name = String(raw.name ?? '').trim();

  const rawSku = String(raw.sku ?? '').trim();
  const fallbackSkuBase = `GG-${id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toUpperCase() || 'ITEM'}`;
  let sku = rawSku || fallbackSkuBase;
  let skuNormalized = normalizeSku(sku);

  if (skuNormalized && usedNormalizedSkus.has(skuNormalized)) {
    const suffix = id.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || 'DUP';
    sku = `${sku}-${suffix}`.slice(0, 64);
    skuNormalized = normalizeSku(sku);
  }
  if (skuNormalized) {
    usedNormalizedSkus.add(skuNormalized);
  }

  const description = String(raw.description ?? '').trim();
  const price = Math.round(toFiniteNonNegativeNumber(raw.price, 0) * 100) / 100;
  const oldPrice = Math.round(
    toFiniteNonNegativeNumber(raw.oldPrice ?? raw.old_price, 0) * 100
  ) / 100;

  const rawDiscountVal = raw.discount;
  let discount = 0;
  if (rawDiscountVal !== undefined && rawDiscountVal !== null && rawDiscountVal !== '') {
    const parsedDiscount = Number(rawDiscountVal);
    if (Number.isFinite(parsedDiscount) && parsedDiscount >= 0) {
      discount = Math.min(100, Math.max(0, Math.round(parsedDiscount)));
    }
  } else if (oldPrice > price && price > 0) {
    discount = getDiscountPercent(price, oldPrice);
  }

  const categorySlug = String(raw.categorySlug ?? raw.category_slug ?? '').trim();
  const matchedCategory = CATEGORIES.find((c) => c.slug === categorySlug);
  const category = String(raw.category ?? matchedCategory?.name ?? '').trim();
  const subcategorySlug = String(raw.subcategorySlug ?? raw.subcategory_slug ?? '').trim();

  const occasion = parseJsonStringArray(raw.occasion);
  const recipient = parseJsonStringArray(raw.recipient);

  const combinedImages = Array.from(
    new Set(
      [
        ...parseJsonStringArray(raw.images),
        ...(typeof raw.image === 'string' && raw.image.trim() ? [raw.image.trim()] : []),
        ...parseJsonStringArray(raw.additionalImages),
      ].filter(Boolean)
    )
  ).slice(0, 10);
  const image = combinedImages[0] ?? '';

  const stock = Math.max(0, Math.floor(toFiniteNonNegativeNumber(raw.stock, 0)));
  const status: 'active' | 'inactive' = raw.status === 'inactive' ? 'inactive' : 'active';
  const isFeatured = Boolean(raw.isFeatured ?? raw.is_featured ?? false);
  const isBestseller = Boolean(raw.isBestseller ?? raw.is_bestseller ?? false);
  const isPersonalized = Boolean(raw.isPersonalized ?? raw.is_personalized ?? false);

  const rating = Math.min(
    5,
    Math.max(0, Math.round(toFiniteNonNegativeNumber(raw.rating, 0) * 100) / 100)
  );
  const reviewCount = Math.max(
    0,
    Math.floor(toFiniteNonNegativeNumber(raw.reviewCount ?? raw.review_count, 0))
  );

  const createdAt = toIsoTimestamp(raw.createdAt ?? raw.created_at, nowIso);
  const updatedAt = toIsoTimestamp(raw.updatedAt ?? raw.updated_at, nowIso);

  return {
    id,
    name,
    sku,
    sku_normalized: skuNormalized,
    description,
    price,
    old_price: oldPrice,
    discount,
    category,
    category_slug: categorySlug,
    subcategory_slug: subcategorySlug,
    occasion,
    recipient,
    image,
    images: combinedImages,
    stock,
    status,
    is_featured: isFeatured,
    is_bestseller: isBestseller,
    is_personalized: isPersonalized,
    rating,
    review_count: reviewCount,
    created_at: createdAt,
    updated_at: updatedAt,
  };
}

async function fetchFirestoreProductsForSync(): Promise<Record<string, unknown>[]> {
  try {
    const snap = await getDocs(collection(db, 'products'));
    return snap.docs.map((docSnap) => ({
      ...(docSnap.data() as Record<string, unknown>),
      id: docSnap.id,
    }));
  } catch (err) {
    // If Firebase admin is not signed in, Firestore rules still allow reading active products
    try {
      const activeSnap = await getDocs(
        query(collection(db, 'products'), where('status', '==', 'active'))
      );
      return activeSnap.docs.map((docSnap) => ({
        ...(docSnap.data() as Record<string, unknown>),
        id: docSnap.id,
      }));
    } catch {
      console.warn('[Sync] Skipping Firestore products source (not accessible):', err);
      return [];
    }
  }
}

export async function syncAllProductsToSupabase(
  currentAdminProducts: Product[],
  onProgress?: (progress: { syncedCount: number; totalCount: number }) => void
): Promise<SyncProductsResult> {
  const client = await getSupabaseClient();
  const {
    data: { session },
    error: sessionError,
  } = await client.auth.getSession();

  if (sessionError) {
    throw new Error(sessionError.message || 'Unable to verify Supabase admin session.');
  }
  if (!session) {
    throw new Error('You must be signed in as an admin to sync products to Supabase.');
  }

  const firestoreProducts = await fetchFirestoreProductsForSync();

  // Merge every product in the app by id without deleting any existing rows.
  // Admin-loaded products override older Firestore copies if the same id exists in both.
  const mergedById = new Map<string, Record<string, unknown>>();
  for (const item of firestoreProducts) {
    const id = String(item.id ?? '').trim();
    if (!id) continue;
    if (String(item.categorySlug ?? item.category_slug ?? '').trim() === 'flowers-cakes') continue;
    mergedById.set(id, item);
  }
  for (const prod of currentAdminProducts) {
    const id = String(prod.id ?? '').trim();
    if (!id) continue;
    mergedById.set(id, prod as unknown as Record<string, unknown>);
  }

  const allRecords = Array.from(mergedById.values());
  if (allRecords.length === 0) {
    return {
      syncedCount: 0,
      totalFound: 0,
      batchesCompleted: 0,
      firestoreCount: firestoreProducts.length,
      currentCount: currentAdminProducts.length,
    };
  }

  // Reserve existing admin product SKUs first so their SKUs remain unchanged on upsert
  const nowIso = new Date().toISOString();
  const orderedRecords = [
    ...currentAdminProducts
      .map((p) => mergedById.get(p.id))
      .filter((r): r is Record<string, unknown> => Boolean(r)),
    ...allRecords.filter((r) => !currentAdminProducts.some((p) => p.id === String(r.id ?? '').trim())),
  ];

  const usedNormalizedSkus = new Set<string>();
  const rows: StrictSupabaseProductUpsertRow[] = orderedRecords.map((record) =>
    buildStrictUpsertRow(record, usedNormalizedSkus, nowIso)
  );

  const BATCH_SIZE = 50;
  let syncedCount = 0;
  let batchesCompleted = 0;

  onProgress?.({ syncedCount: 0, totalCount: rows.length });

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    const { error } = await client
      .from('products')
      .upsert(batch, { onConflict: 'id' });

    if (error) {
      console.error('[Supabase Admin] Sync all products failed:', {
        url: getSupabaseProjectUrl(),
        batchNumber: batchesCompleted + 1,
        syncedBeforeError: syncedCount,
        error,
      });
      const exactParts = [
        error.message,
        error.details ? `Details: ${error.details}` : '',
        error.hint ? `Hint: ${error.hint}` : '',
        error.code ? `(code: ${error.code})` : '',
      ].filter(Boolean);
      throw new Error(exactParts.join(' — ') || 'Supabase upsert failed.');
    }

    syncedCount += batch.length;
    batchesCompleted += 1;
    onProgress?.({ syncedCount, totalCount: rows.length });
  }

  return {
    syncedCount,
    totalFound: rows.length,
    batchesCompleted,
    firestoreCount: firestoreProducts.length,
    currentCount: currentAdminProducts.length,
  };
}

export function downloadBulkTemplate(format: 'csv' | 'xlsx') {
  const sheet = XLSX.utils.json_to_sheet([
    {
      'Product Name': 'Handcrafted Brass Diya Gift Box',
      SKU: 'GG-BRASS-001',
      Category: 'festival-gifts',
      Subcategory: 'diwali-hampers',
      Description: 'Artisanal solid brass diya pair packed in a velvet-lined keepsake gift box.',
      'Original Price / MRP': 1499,
      'Selling Price': 1199,
      'Available Stock Quantity': 25,
      Status: 'Active',
      'Featured Product': 'Yes',
      'Image URLs': '/assets/images/cat_spiritual_gifts_1794077854266.jpg',
    },
    {
      'Product Name': 'Engraved Rosewood Pen & Journal Set',
      SKU: 'GG-CORP-002',
      Category: 'corporate-gifts',
      Subcategory: 'desk-organizers',
      Description: 'Monogrammed leather-bound journal paired with a weighted rosewood rollerball pen.',
      'Original Price / MRP': 1999,
      'Selling Price': 1599,
      'Available Stock Quantity': 40,
      Status: 'Active',
      'Featured Product': 'No',
      'Image URLs': '/assets/images/cat_corporate_1794043455535.jpg',
    },
  ]);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Products');
  if (format === 'csv') {
    XLSX.writeFile(wb, 'gift-gallery-products-template.csv', { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, 'gift-gallery-products-template.xlsx', { bookType: 'xlsx' });
  }
}
