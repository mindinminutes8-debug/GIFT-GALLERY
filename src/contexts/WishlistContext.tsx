import React, { createContext, useContext, useEffect, useState } from 'react';
import { arrayRemove, arrayUnion, doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';

interface WishlistContextValue {
  wishlist: string[];
  toggleWishlist: (productId: string) => Promise<void>;
  isInWishlist: (productId: string) => boolean;
}

const WishlistContext = createContext<WishlistContextValue | undefined>(undefined);
const WISHLIST_KEY = 'gift-gallery-wishlist';

export const WishlistProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [wishlist, setWishlist] = useState<string[]>([]);

  useEffect(() => {
    (async () => {
      if (!user) {
        try {
          const saved = localStorage.getItem(WISHLIST_KEY);
          setWishlist(saved ? JSON.parse(saved) : []);
        } catch {
          setWishlist([]);
        }
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (snap.exists()) {
          setWishlist(snap.data().wishlist || []);
        }
      } catch (err) {
        console.error('Wishlist fetch error:', err);
      }
    })();
  }, [user]);

  const toggleWishlist = async (productId: string) => {
    const adding = !wishlist.includes(productId);
    setWishlist((prev) => (adding ? [...prev, productId] : prev.filter((id) => id !== productId)));

    if (user) {
      await updateDoc(doc(db, 'users', user.uid), {
        wishlist: adding ? arrayUnion(productId) : arrayRemove(productId),
      }).catch((err) => console.error('Wishlist Firestore update failed:', err));
    } else {
      const next = adding ? [...wishlist, productId] : wishlist.filter((id) => id !== productId);
      localStorage.setItem(WISHLIST_KEY, JSON.stringify(next));
    }
  };

  const isInWishlist = (productId: string) => wishlist.includes(productId);

  return (
    <WishlistContext.Provider value={{ wishlist, toggleWishlist, isInWishlist }}>
      {children}
    </WishlistContext.Provider>
  );
};

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error('useWishlist must be used within a WishlistProvider');
  return ctx;
}
