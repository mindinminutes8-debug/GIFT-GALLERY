import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDoc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, googleProvider, isVerifiedAdminUser } from '../lib/firebase';
import { fetchCustomerOccasionProfile } from '../services/occasionMarketingService';
import type { CustomerOccasionProfile, CustomerSpecialDate } from '../types/marketing';
import { UserProfile } from '../types/store';

interface AuthContextValue {
  user: User | null;
  userProfile: UserProfile | null;
  userRole: 'user' | 'admin' | null;
  loyaltyPoints: number;
  lifetimePointsEarned: number;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  isAdmin: boolean;
  occasionProfile: CustomerOccasionProfile | null;
  specialDates: CustomerSpecialDate[];
  occasionSchemaReady: boolean;
  occasionProfileLoading: boolean;
  profileComplete: boolean;
  refreshOccasionProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function formatAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error('Sign-in was cancelled. Click "Continue with Google" to try again.');
  }
  if (code === 'auth/popup-blocked') {
    return new Error('Sign-in popup was blocked by your browser. Please allow popups and try again.');
  }
  if (code === 'auth/operation-not-allowed') {
    return new Error('This sign-in method is not enabled. Please continue with Google Sign-In.');
  }
  if (err instanceof Error) return err;
  return new Error('Authentication failed. Please try again.');
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [userRole, setUserRole] = useState<'user' | 'admin' | null>(null);
  const [loyaltyPoints, setLoyaltyPoints] = useState(0);
  const [lifetimePointsEarned, setLifetimePointsEarned] = useState(0);
  const [loading, setLoading] = useState(true);

  const [occasionProfile, setOccasionProfile] = useState<CustomerOccasionProfile | null>(null);
  const [specialDates, setSpecialDates] = useState<CustomerSpecialDate[]>([]);
  const [occasionSchemaReady, setOccasionSchemaReady] = useState(false);
  const [occasionProfileLoading, setOccasionProfileLoading] = useState(false);
  const [profileComplete, setProfileComplete] = useState(true);

  const refreshOccasionProfile = useCallback(async () => {
    if (!auth.currentUser) {
      setOccasionProfile(null);
      setSpecialDates([]);
      setOccasionSchemaReady(false);
      setProfileComplete(true);
      setOccasionProfileLoading(false);
      return;
    }
    setOccasionProfileLoading(true);
    try {
      const res = await fetchCustomerOccasionProfile();
      setOccasionSchemaReady(Boolean(res.schemaReady));
      setOccasionProfile(res.profile || null);
      setSpecialDates(res.specialDates || []);
      setProfileComplete(res.schemaReady ? Boolean(res.profileComplete) : true);
    } catch {
      // Do not break existing storefront if marketing API or Supabase is not configured yet
      setOccasionSchemaReady(false);
      setProfileComplete(true);
    } finally {
      setOccasionProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    let unsubProfile: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = undefined;
      }

      if (fbUser) {
        setUser(fbUser);
        void refreshOccasionProfile();
        const userRef = doc(db, 'users', fbUser.uid);
        const isAllowedAdmin = isVerifiedAdminUser(fbUser);
        const computedRole: 'admin' | 'user' = isAllowedAdmin ? 'admin' : 'user';

        try {
          const snap = await getDoc(userRef);
          if (snap.exists()) {
            if (snap.data()?.role !== computedRole) {
              await updateDoc(userRef, {
                role: computedRole,
                updatedAt: new Date().toISOString(),
              }).catch(() => {});
            }
          } else {
            await setDoc(userRef, {
              uid: fbUser.uid,
              email: fbUser.email || '',
              name: fbUser.displayName || '',
              role: computedRole,
              wishlist: [],
              recentSearches: [],
              loyaltyPoints: 0,
              lifetimePointsEarned: 0,
              createdAt: new Date().toISOString(),
            });
          }

          unsubProfile = onSnapshot(
            userRef,
            (docSnap) => {
              if (docSnap.exists()) {
                const data = docSnap.data();
                const pts = Number(data.loyaltyPoints ?? 0);
                const lifetime = Number(data.lifetimePointsEarned ?? 0);
                setUserProfile({
                  uid: data.uid || fbUser.uid,
                  email: data.email || fbUser.email || '',
                  name: data.name || fbUser.displayName || '',
                  role: computedRole,
                  wishlist: data.wishlist || [],
                  recentSearches: data.recentSearches || [],
                  loyaltyPoints: pts,
                  lifetimePointsEarned: lifetime,
                  createdAt: data.createdAt,
                  updatedAt: data.updatedAt,
                });
                setUserRole(computedRole);
                setLoyaltyPoints(pts);
                setLifetimePointsEarned(lifetime);
              }
              setLoading(false);
            },
            (err) => {
              console.warn('User profile snapshot warning:', err);
              setLoading(false);
            }
          );
        } catch (err) {
          console.warn('Auth user sync warning:', err);
          setLoading(false);
        }
      } else {
        setUser(null);
        setUserProfile(null);
        setUserRole(null);
        setLoyaltyPoints(0);
        setLifetimePointsEarned(0);
        setOccasionProfile(null);
        setSpecialDates([]);
        setOccasionSchemaReady(false);
        setProfileComplete(true);
        setOccasionProfileLoading(false);
        setLoading(false);
      }
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, [refreshOccasionProfile]);

  const signInWithGoogle = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const friendly = formatAuthError(err);
      console.warn('Google Sign In warning:', friendly.message);
      throw friendly;
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (err) {
      console.warn('Logout warning:', err);
    }
  };

  const isAdmin = isVerifiedAdminUser(user);

  return (
    <AuthContext.Provider
      value={{
        user,
        userProfile,
        userRole,
        loyaltyPoints,
        lifetimePointsEarned,
        loading,
        signInWithGoogle,
        logout,
        isAdmin,
        occasionProfile,
        specialDates,
        occasionSchemaReady,
        occasionProfileLoading,
        profileComplete,
        refreshOccasionProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
