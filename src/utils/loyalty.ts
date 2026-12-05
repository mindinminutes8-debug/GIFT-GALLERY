import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { LoyaltyTransaction, Order } from '../types/store';

export const LOYALTY_CONFIG = {
  EARN_RATE: 0.05,
  POINT_VALUE_INR: 1,
  MIN_REDEEM_POINTS: 10,
};

export function calculateOrderTotal(order: {
  items?: Array<{ price?: number; quantity?: number }>;
  pointsDiscount?: number;
  occasionDiscount?: number;
}): number {
  const itemsSum = (order.items || []).reduce((sum, item) => {
    const price = Number(item?.price);
    const qty = Number(item?.quantity);
    if (!Number.isFinite(price) || !Number.isFinite(qty) || price < 0 || qty < 0) {
      return sum;
    }
    return sum + price * qty;
  }, 0);
  const pointsDisc = Math.max(0, Number(order.pointsDiscount) || 0);
  const occasionDisc = Math.max(0, Number(order.occasionDiscount) || 0);
  return Math.max(0, Math.round((itemsSum - pointsDisc - occasionDisc) * 100) / 100);
}

export function calculatePointsEarned(amountInr: number): number {
  if (!amountInr || amountInr <= 0) return 0;
  return Math.floor(amountInr * LOYALTY_CONFIG.EARN_RATE);
}

export function getLoyaltyTier(lifetimePoints: number) {
  if (lifetimePoints >= 1500) {
    return {
      name: 'Gold Patron',
      nextTierName: null as string | null,
      nextTierThreshold: null as number | null,
      minPoints: 1500,
      badgeClass: 'bg-gold text-burgundy border-gold',
      perks: 'Priority gifting concierge & top reward status',
    };
  }
  if (lifetimePoints >= 500) {
    return {
      name: 'Silver Curator',
      nextTierName: 'Gold Patron',
      nextTierThreshold: 1500,
      minPoints: 500,
      badgeClass: 'bg-stone-200 text-stone-800 border-stone-300',
      perks: 'Curated seasonal previews & bonus event points',
    };
  }
  return {
    name: 'Bronze Member',
    nextTierName: 'Silver Curator',
    nextTierThreshold: 500,
    minPoints: 0,
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    perks: 'Earn 5 points per ₹100 spent on every purchase',
  };
}

/**
 * Atomically creates an order and deducts redeemed loyalty points (if any).
 * Earned points are NOT granted client-side; they are awarded only after payment verification.
 */
export async function submitOrderWithLoyaltyRedemption({
  orderId,
  orderPayload,
  userId,
  pointsRedeemed,
}: {
  orderId: string;
  orderPayload: Record<string, unknown>;
  userId: string;
  pointsRedeemed: number;
}): Promise<{ orderId: string; actualRedeemed: number }> {
  const orderRef = doc(db, 'orders', orderId);
  const userRef = doc(db, 'users', userId);
  const txCol = collection(db, 'users', userId, 'loyaltyTransactions');

  const requestedRedeem = Math.max(0, Math.floor(Number(pointsRedeemed) || 0));

  try {
    return await runTransaction(db, async (tx) => {
      if (requestedRedeem > 0) {
        if (requestedRedeem < LOYALTY_CONFIG.MIN_REDEEM_POINTS) {
          throw new Error(`Minimum ${LOYALTY_CONFIG.MIN_REDEEM_POINTS} points required to redeem.`);
        }
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) {
          throw new Error('User profile not found for loyalty redemption.');
        }
        const userData = userSnap.data();
        const currentPoints = Math.max(0, Math.floor(Number(userData?.loyaltyPoints || 0)));
        if (requestedRedeem > currentPoints) {
          throw new Error(`Insufficient loyalty points (available: ${currentPoints}).`);
        }

        const now = new Date().toISOString();
        const newBalance = currentPoints - requestedRedeem;

        tx.update(userRef, {
          loyaltyPoints: newBalance,
          lifetimePointsEarned: Number(userData?.lifetimePointsEarned || 0),
          updatedAt: now,
        });

        const txDoc = doc(txCol);
        tx.set(txDoc, {
          userId,
          type: 'redeemed',
          points: requestedRedeem,
          description: `Redeemed ₹${requestedRedeem} on Order #${orderId.slice(0, 8)}`,
          orderId,
          createdAt: now,
        });
      }

      tx.set(orderRef, {
        ...orderPayload,
        loyaltyProcessed: false,
      });

      return { orderId, actualRedeemed: requestedRedeem };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${orderId}`);
  }
}

/**
 * Admin-only: Awards earned loyalty points once an order's payment is verified as Paid.
 */
export async function awardOrderEarnedPoints(
  order: Order
): Promise<{ awarded: number; skipped: boolean }> {
  if (!order.userId || order.userId === 'guest') {
    return { awarded: 0, skipped: true };
  }

  const orderRef = doc(db, 'orders', order.id);
  const userRef = doc(db, 'users', order.userId);
  const txCol = collection(db, 'users', order.userId, 'loyaltyTransactions');

  try {
    return await runTransaction(db, async (tx) => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) {
        return { awarded: 0, skipped: true };
      }
      const latestOrder = orderSnap.data();
      if (latestOrder?.loyaltyProcessed === true) {
        return { awarded: 0, skipped: true };
      }

      const calculatedTotal = calculateOrderTotal({
        items: Array.isArray(latestOrder?.items) ? latestOrder.items : order.items,
        pointsDiscount: Number(latestOrder?.pointsDiscount ?? order.pointsDiscount ?? 0),
        occasionDiscount: Number(latestOrder?.occasionDiscount ?? order.occasionDiscount ?? 0),
      });
      const pointsToAward = calculatePointsEarned(calculatedTotal);
      const now = new Date().toISOString();

      if (pointsToAward > 0) {
        const userSnap = await tx.get(userRef);
        if (userSnap.exists()) {
          const userData = userSnap.data();
          const currentPoints = Math.max(0, Math.floor(Number(userData?.loyaltyPoints || 0)));
          const lifetimeEarned = Math.max(0, Math.floor(Number(userData?.lifetimePointsEarned || 0)));

          tx.update(userRef, {
            loyaltyPoints: currentPoints + pointsToAward,
            lifetimePointsEarned: lifetimeEarned + pointsToAward,
            updatedAt: now,
          });

          const txDoc = doc(txCol);
          tx.set(txDoc, {
            userId: order.userId,
            type: 'earned',
            points: pointsToAward,
            description: `Earned from verified Order #${order.id.slice(0, 8)}`,
            orderId: order.id,
            createdAt: now,
          });
        }
      }

      tx.update(orderRef, {
        loyaltyProcessed: true,
        updatedAt: now,
      });

      return { awarded: pointsToAward, skipped: false };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orders/${order.id}`);
  }
}

export async function getLoyaltyHistory(
  userId: string,
  maxItems = 25
): Promise<LoyaltyTransaction[]> {
  const path = `users/${userId}/loyaltyTransactions`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(maxItems))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoyaltyTransaction, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getUserOrders(userId: string): Promise<Order[]> {
  const path = 'orders';
  try {
    const snap = await getDocs(query(collection(db, path), where('userId', '==', userId)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
