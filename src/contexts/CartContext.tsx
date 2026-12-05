import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  fetchActiveProductsFromSupabase,
  subscribeActiveProducts,
} from '../services/productService';
import { CartItem, Product } from '../types/store';

interface CartContextValue {
  items: CartItem[];
  addToCart: (product: Product, quantity?: number, giftMessage?: string, giftWrap?: boolean) => void;
  removeFromCart: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  refreshCart: () => Promise<void>;
  clearCart: () => void;
  subtotal: number;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);
const CART_STORAGE_KEY = 'gift-gallery-cart';

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  }, [items]);

  const applyLiveCatalog = useCallback((products: Product[]) => {
    if (products.length === 0) return;
    const map = new Map(products.map((p) => [p.id, p]));
    setItems((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next: CartItem[] = [];
      for (const item of prev) {
        const live = map.get(item.id);
        if (!live || live.stock <= 0) {
          changed = true;
          continue;
        }
        const cappedQty = Math.min(item.quantity, live.stock);
        if (
          live.price !== item.price ||
          live.oldPrice !== item.oldPrice ||
          live.discount !== item.discount ||
          live.name !== item.name ||
          live.image !== item.image ||
          live.stock !== item.stock ||
          cappedQty !== item.quantity
        ) {
          changed = true;
          next.push({
            ...item,
            ...live,
            quantity: Math.max(1, cappedQty),
            giftMessage: item.giftMessage,
            giftWrap: item.giftWrap,
          });
        } else {
          next.push(item);
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const refreshCart = useCallback(async () => {
    try {
      const products = await fetchActiveProductsFromSupabase();
      applyLiveCatalog(products);
    } catch {
      // Keep existing cart items if live refresh fails transiently
    }
  }, [applyLiveCatalog]);

  // Keep cart prices/stock synced with active Supabase catalog
  useEffect(() => {
    const unsub = subscribeActiveProducts(applyLiveCatalog);
    return () => unsub();
  }, [applyLiveCatalog]);

  const addToCart = (
    product: Product,
    quantity = 1,
    giftMessage?: string,
    giftWrap?: boolean
  ) => {
    if (!product || product.stock <= 0) return;
    setItems((prev) => {
      const existing = prev.find((i) => i.id === product.id);
      const maxStock = product.stock;
      if (existing) {
        return prev.map((i) =>
          i.id === product.id
            ? {
                ...i,
                ...product,
                quantity: Math.min(maxStock, i.quantity + quantity),
                ...(giftMessage !== undefined ? { giftMessage } : { giftMessage: i.giftMessage }),
                ...(giftWrap !== undefined ? { giftWrap } : { giftWrap: i.giftWrap }),
              }
            : i
        );
      }
      return [
        ...prev,
        {
          ...product,
          quantity: Math.min(maxStock, Math.max(1, quantity)),
          giftMessage,
          giftWrap,
        },
      ];
    });
  };

  const removeFromCart = (productId: string) => {
    setItems((prev) => prev.filter((i) => i.id !== productId));
  };

  const updateQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(productId);
      return;
    }
    setItems((prev) =>
      prev
        .filter((i) => i.id !== productId || i.stock > 0)
        .map((i) => {
          if (i.id !== productId) return i;
          return { ...i, quantity: Math.min(i.stock, Math.max(1, quantity)) };
        })
    );
  };

  const clearCart = () => setItems([]);

  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [items]
  );

  return (
    <CartContext.Provider
      value={{ items, addToCart, removeFromCart, updateQuantity, refreshCart, clearCart, subtotal }}
    >
      {children}
    </CartContext.Provider>
  );
};

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within a CartProvider');
  return ctx;
}
