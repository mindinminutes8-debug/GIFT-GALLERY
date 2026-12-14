import { CATEGORIES } from '../data/storeConfig';
import { Category, Product } from '../types/store';

function normalizeText(value?: string | null): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesCategoryFilter(product: Product, selectedCategory: string): boolean {
  if (!selectedCategory || selectedCategory === 'All') return true;
  const target = selectedCategory.trim().toLowerCase();
  const productSlug = (product.categorySlug || '').trim().toLowerCase();
  const productCategory = (product.category || '').trim().toLowerCase();

  if (productSlug === target || productCategory === target) {
    return true;
  }

  const extraSlugs = (product.additionalCategories || []).map((c) =>
    (c.categorySlug || '').trim().toLowerCase()
  );
  if (extraSlugs.includes(target)) {
    return true;
  }

  const matchedConfigCategory = CATEGORIES.find(
    (c) => c.slug.toLowerCase() === target || c.name.toLowerCase() === target
  );
  if (matchedConfigCategory) {
    const configSlug = matchedConfigCategory.slug.toLowerCase();
    if (
      productSlug === configSlug ||
      productCategory === matchedConfigCategory.name.toLowerCase() ||
      extraSlugs.includes(configSlug)
    ) {
      return true;
    }
  }

  return false;
}

export function buildProductSearchText(product: Product): string {
  const matchedCategory = CATEGORIES.find(
    (c) =>
      c.slug.toLowerCase() === (product.categorySlug || '').toLowerCase() ||
      c.name.toLowerCase() === (product.category || '').toLowerCase()
  );

  const matchedSubcategory = matchedCategory?.subcategories?.find(
    (sub) => sub.slug.toLowerCase() === (product.subcategorySlug || '').toLowerCase()
  );

  const extraCategoryTerms = (product.additionalCategories || []).flatMap((extra) => {
    const cfgCat = CATEGORIES.find(
      (c) => c.slug.toLowerCase() === (extra.categorySlug || '').toLowerCase()
    );
    const cfgSub = cfgCat?.subcategories?.find(
      (s) => s.slug.toLowerCase() === (extra.subcategorySlug || '').toLowerCase()
    );
    return [
      extra.categorySlug || '',
      extra.subcategorySlug || '',
      cfgCat?.name || '',
      cfgSub?.name || '',
    ];
  });

  const specValues = product.specifications
    ? Object.entries(product.specifications).flatMap(([k, v]) => [k, v])
    : [];

  const parts: string[] = [
    product.name || '',
    product.sku || '',
    product.category || '',
    product.categorySlug || '',
    product.subcategorySlug || '',
    matchedCategory?.name || '',
    matchedSubcategory?.name || '',
    ...extraCategoryTerms,
    product.description || '',
    ...(product.occasion || []),
    ...(product.tags || []),
    ...(product.recipient || []),
    ...specValues,
    product.isPersonalized ? 'personalized custom customized' : '',
    product.isBestseller ? 'bestseller popular' : '',
    product.isFeatured ? 'featured' : '',
  ];

  return normalizeText(parts.join(' '));
}

export function matchesProductSearch(product: Product, rawQuery: string): boolean {
  const normalizedQuery = normalizeText(rawQuery);
  if (!normalizedQuery) return true;

  const haystack = buildProductSearchText(product);
  if (haystack.includes(normalizedQuery)) return true;

  const tokens = normalizedQuery.split(' ').filter(Boolean);
  if (tokens.length <= 1) return false;
  return tokens.every((token) => haystack.includes(token));
}

export function filterProductsForSearch(
  products: Product[],
  rawQuery: string,
  selectedCategory = 'All'
): Product[] {
  const trimmedQuery = rawQuery.trim();
  const normalizedQuery = normalizeText(trimmedQuery);

  const matched = products.filter(
    (product) =>
      matchesCategoryFilter(product, selectedCategory) &&
      matchesProductSearch(product, trimmedQuery)
  );

  if (!normalizedQuery) return matched;

  return [...matched].sort((a, b) => {
    const aName = normalizeText(a.name);
    const bName = normalizeText(b.name);
    const aNameHit = aName.includes(normalizedQuery) ? 2 : 0;
    const bNameHit = bName.includes(normalizedQuery) ? 2 : 0;
    const aCatHit = normalizeText(a.category).includes(normalizedQuery) ? 1 : 0;
    const bCatHit = normalizeText(b.category).includes(normalizedQuery) ? 1 : 0;
    return bNameHit + bCatHit - (aNameHit + aCatHit);
  });
}

export function filterCategoriesForSearch(
  rawQuery: string,
  selectedCategory = 'All',
  categories: Category[] = CATEGORIES
): Category[] {
  const normalizedQuery = normalizeText(rawQuery);
  if (!normalizedQuery) return [];

  const tokens = normalizedQuery.split(' ').filter(Boolean);

  const matched = categories.filter((cat) => {
    if (selectedCategory && selectedCategory !== 'All' && cat.slug !== selectedCategory) {
      return false;
    }
    const subText = (cat.subcategories || []).map((s) => `${s.name} ${s.slug}`).join(' ');
    const haystack = normalizeText(`${cat.name} ${cat.slug} ${cat.description} ${subText}`);
    return haystack.includes(normalizedQuery) || tokens.every((t) => haystack.includes(t));
  });

  return [...matched].sort((a, b) => {
    const aNameHit = normalizeText(a.name).includes(normalizedQuery) ? 2 : 0;
    const bNameHit = normalizeText(b.name).includes(normalizedQuery) ? 2 : 0;
    const aSlugHit = normalizeText(a.slug).includes(normalizedQuery) ? 1 : 0;
    const bSlugHit = normalizeText(b.slug).includes(normalizedQuery) ? 1 : 0;
    return bNameHit + bSlugHit - (aNameHit + aSlugHit);
  });
}
