import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Loader2,
  Search,
  ShoppingBag,
  X,
  XCircle,
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { useToast } from '../../contexts/ToastContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { copyToClipboardSafely, resolvePaymentScreenshotUrl } from '../../services/paymentService';
import { syncOrderOfferStatus } from '../../services/occasionMarketingService';
import { fetchProductByIdFromSupabase, patchProductFields } from '../../services/productService';
import { Order, OrderStatus, PaymentVerificationStatus } from '../../types/store';
import { formatINR } from '../../utils/formatters';
import {
  awardOrderEarnedPoints,
  calculateOrderTotal,
  calculatePointsEarned,
} from '../../utils/loyalty';

interface OrdersPanelProps {
  orders: Order[];
  onReload: () => Promise<void>;
}

interface PendingConfirmAction {
  type: 'paid' | 'confirmed';
  order: Order;
}

function getPaymentStatusBadge(status?: PaymentVerificationStatus) {
  switch (status) {
    case 'paid':
      return {
        label: 'Paid',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'rejected':
      return {
        label: 'Rejected',
        className: 'bg-red-50 text-red-700 border-red-200',
      };
    case 'failed':
      return {
        label: 'Failed',
        className: 'bg-red-50 text-red-700 border-red-200',
      };
    case 'pending_verification':
      return {
        label: 'Pending verification',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    default:
      return {
        label: 'Pending',
        className: 'bg-stone-100 text-stone-700 border-stone-200',
      };
  }
}

function getPaymentMethodBadge(method: Order['paymentMethod'], paidTo?: Order['paidTo']) {
  switch (method) {
    case 'STRIPE':
      return { label: 'Stripe Card', className: 'bg-purple-100 text-purple-800 border-purple-200' };
    case 'UPI':
      return {
        label: paidTo === 'alternate' ? 'UPI • Alternate' : paidTo === 'primary' ? 'UPI • Primary' : 'UPI',
        className:
          paidTo === 'alternate'
            ? 'bg-amber-100 text-amber-900 border-amber-200'
            : 'bg-blue-100 text-blue-800 border-blue-200',
      };
    case 'BANK_TRANSFER':
      return { label: 'Bank Transfer', className: 'bg-indigo-100 text-indigo-800 border-indigo-200' };
    default:
      return {
        label: String(method || 'Online'),
        className: 'bg-stone-100 text-stone-700 border-stone-200',
      };
  }
}

export const OrdersPanel: React.FC<OrdersPanelProps> = ({ orders, onReload }) => {
  const { showToast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'paid' | 'rejected'>('all');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<PendingConfirmAction | null>(null);
  const [proofModal, setProofModal] = useState<{
    orderId: string;
    utr?: string;
    url: string;
  } | null>(null);
  const [loadingProofId, setLoadingProofId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const pending = orders.filter(
      (o) => !o.paymentStatus || o.paymentStatus === 'pending' || o.paymentStatus === 'pending_verification'
    ).length;
    const paid = orders.filter((o) => o.paymentStatus === 'paid').length;
    const rejected = orders.filter((o) => o.paymentStatus === 'rejected').length;
    return { total: orders.length, pending, paid, rejected };
  }, [orders]);

  const utrCounts = useMemo(() => {
    const freq = new Map<string, number>();
    for (const o of orders) {
      const normalized = (o.utrNumber || '').trim().toUpperCase();
      if (normalized) {
        freq.set(normalized, (freq.get(normalized) || 0) + 1);
      }
    }
    return freq;
  }, [orders]);

  const getDuplicateUtrCount = (utr?: string): number => {
    const normalized = (utr || '').trim().toUpperCase();
    if (!normalized) return 0;
    const count = utrCounts.get(normalized) || 0;
    return count > 1 ? count : 0;
  };

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      if (statusFilter === 'pending') {
        const isPending =
          !order.paymentStatus ||
          order.paymentStatus === 'pending' ||
          order.paymentStatus === 'pending_verification';
        if (!isPending) return false;
      } else if (statusFilter === 'paid' && order.paymentStatus !== 'paid') {
        return false;
      } else if (statusFilter === 'rejected' && order.paymentStatus !== 'rejected') {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches =
          order.id.toLowerCase().includes(q) ||
          (order.shipping?.fullName || '').toLowerCase().includes(q) ||
          (order.shipping?.email || order.userEmail || '').toLowerCase().includes(q) ||
          (order.shipping?.phone || '').toLowerCase().includes(q) ||
          (order.utrNumber || '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [orders, statusFilter, searchQuery]);

  const executePaymentDecision = async (order: Order, nextPaymentStatus: 'paid' | 'rejected') => {
    setUpdatingOrderId(order.id);
    const path = `orders/${order.id}`;
    try {
      const nextFulfillmentStatus: OrderStatus =
        nextPaymentStatus === 'paid'
          ? order.status === 'pending' || order.status === 'cancelled'
            ? 'confirmed'
            : order.status
          : 'cancelled';

      await updateDoc(doc(db, 'orders', order.id), {
        paymentStatus: nextPaymentStatus,
        status: nextFulfillmentStatus,
        updatedAt: new Date().toISOString(),
      });

      if (nextPaymentStatus === 'paid') {
        if (order.paymentStatus !== 'paid') {
          for (const item of order.items || []) {
            if (!item.id) continue;
            const qty = Math.max(1, Math.floor(Number(item.quantity || 1)));
            await fetchProductByIdFromSupabase(item.id, true)
              .then((liveProd) => {
                if (!liveProd) return;
                return patchProductFields(item.id, {
                  stock: Math.max(0, liveProd.stock - qty),
                });
              })
              .catch(() => {});
          }
        }
        await awardOrderEarnedPoints(order).catch((err) => {
          console.warn('Could not award order loyalty points:', err);
        });
        await syncOrderOfferStatus(order.id, 'finalize').catch((err) => {
          console.warn('Could not finalize occasion offer redemption:', err);
        });
      } else if (nextPaymentStatus === 'rejected') {
        await syncOrderOfferStatus(order.id, 'release').catch((err) => {
          console.warn('Could not release occasion offer reservation:', err);
        });
      }

      await onReload();
      showToast(
        nextPaymentStatus === 'paid'
          ? `Order #${order.id.slice(0, 8)} marked Paid & Confirmed`
          : `Order #${order.id.slice(0, 8)} marked Rejected`,
        nextPaymentStatus === 'paid' ? 'success' : 'info'
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, path);
      } catch (wrapped) {
        showToast(wrapped instanceof Error ? wrapped.message : 'Failed to update payment status', 'error');
      }
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const executeOrderStatusChange = async (orderId: string, nextStatus: OrderStatus) => {
    setUpdatingOrderId(orderId);
    const path = `orders/${orderId}`;
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      });
      await onReload();
      showToast(`Order #${orderId.slice(0, 8)} marked ${nextStatus}`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, path);
      } catch (wrapped) {
        showToast(wrapped instanceof Error ? wrapped.message : 'Failed to update order status', 'error');
      }
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleStatusSelectChange = (order: Order, nextStatus: OrderStatus) => {
    if (nextStatus === order.status) return;
    if (nextStatus === 'confirmed') {
      setConfirmAction({ type: 'confirmed', order });
      return;
    }
    void executeOrderStatusChange(order.id, nextStatus);
  };

  const handleConfirmPendingAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    if (action.type === 'paid') {
      await executePaymentDecision(action.order, 'paid');
    } else {
      await executeOrderStatusChange(action.order.id, 'confirmed');
    }
  };

  const handleViewProof = async (order: Order) => {
    if (!order.paymentScreenshotUrl) return;
    setLoadingProofId(order.id);
    try {
      const resolved = await resolvePaymentScreenshotUrl(order.paymentScreenshotUrl);
      if (!resolved) {
        showToast('Payment screenshot unavailable.', 'error');
        return;
      }
      setProofModal({ orderId: order.id, utr: order.utrNumber, url: resolved });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load payment proof.', 'error');
    } finally {
      setLoadingProofId(null);
    }
  };

  const copyUtr = async (utr: string) => {
    const ok = await copyToClipboardSafely(utr);
    showToast(ok ? 'UTR / Transaction ID copied' : 'Could not copy UTR automatically.', ok ? 'success' : 'error');
  };

  const confirmCalcTotal = confirmAction ? calculateOrderTotal(confirmAction.order) : 0;
  const confirmStoredSubtotal = confirmAction ? Number(confirmAction.order.subtotal) || 0 : 0;
  const confirmHasMismatch = confirmAction
    ? Math.abs(confirmCalcTotal - confirmStoredSubtotal) > 0.01
    : false;
  const confirmDuplicateUtrCount = confirmAction
    ? getDuplicateUtrCount(confirmAction.order.utrNumber)
    : 0;
  const confirmEarnedPoints = confirmAction ? calculatePointsEarned(confirmCalcTotal) : 0;

  return (
    <div className="space-y-6">
      {/* Filters & Search Toolbar */}
      <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light p-4 sm:p-6 shadow-xl shadow-burgundy/5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search Order ID, Customer, Phone, or UTR..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-cream-dark border border-gold-light text-xs font-medium text-burgundy outline-none focus:border-burgundy"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              { key: 'all' as const, label: `All (${counts.total})` },
              { key: 'pending' as const, label: `Pending Verification (${counts.pending})` },
              { key: 'paid' as const, label: `Paid (${counts.paid})` },
              { key: 'rejected' as const, label: `Rejected (${counts.rejected})` },
            ].map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() => setStatusFilter(pill.key)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                  statusFilter === pill.key
                    ? 'bg-burgundy text-gold border-burgundy shadow-sm'
                    : 'bg-cream-dark text-burgundy border-gold-light hover:border-burgundy/40'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filteredOrders.length === 0 ? (
        <div className="bg-white rounded-3xl border border-gold-light p-12 text-center space-y-3 shadow-xl shadow-burgundy/5">
          <ShoppingBag className="w-10 h-10 text-gold mx-auto" />
          <h3 className="text-lg font-serif font-bold text-burgundy">No Matching Orders</h3>
          <p className="text-xs text-stone-500">
            {orders.length === 0
              ? 'Customer orders will appear here once placed.'
              : 'Try adjusting your search or verification status filter.'}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Order Cards */}
          <div className="md:hidden space-y-4">
            {filteredOrders.map((order) => {
              const payBadge = getPaymentStatusBadge(order.paymentStatus);
              const methodBadge = getPaymentMethodBadge(order.paymentMethod, order.paidTo);
              const isBusy = updatingOrderId === order.id;
              const storedSubtotal = Number(order.subtotal) || 0;
              const calculatedTotal = calculateOrderTotal(order);
              const hasAmountMismatch = Math.abs(calculatedTotal - storedSubtotal) > 0.01;
              const duplicateUtrCount = getDuplicateUtrCount(order.utrNumber);

              return (
                <div
                  key={order.id}
                  className="bg-white rounded-2xl border border-gold-light p-4 shadow-md space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-black text-burgundy">
                        #{order.id.slice(0, 10)}
                      </span>
                      <p className="font-bold text-sm text-burgundy mt-0.5">
                        {order.shipping?.fullName}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {order.shipping?.phone} • {order.shipping?.city}
                      </p>
                      <p className="text-[11px] text-stone-500 truncate max-w-[200px]">
                        {order.shipping?.email || order.userEmail}
                      </p>
                    </div>
                    <div className="text-right space-y-1">
                      <p className="font-sans font-black text-base text-burgundy tabular-nums">
                        {formatINR(storedSubtotal)}
                      </p>
                      <p className="text-[11px] font-bold text-stone-600 tabular-nums">
                        Calc: {formatINR(calculatedTotal)}
                      </p>
                      {hasAmountMismatch && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-black text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          Amount mismatch
                        </span>
                      )}
                      <div>
                        <span
                          className={`inline-block text-[10px] font-black uppercase px-2 py-0.5 rounded border ${methodBadge.className}`}
                        >
                          {methodBadge.label}
                        </span>
                      </div>
                    </div>
                  </div>

                  {order.utrNumber && (
                    <div className="space-y-1.5">
                      <div className="p-2.5 rounded-xl bg-cream-dark border border-gold-light/60 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[9px] font-black uppercase tracking-wider text-stone-500 block">
                            UTR / Transaction ID
                          </span>
                          <span className="font-mono text-xs font-bold text-burgundy break-all">
                            {order.utrNumber}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyUtr(order.utrNumber!)}
                          className="p-1.5 rounded-lg bg-white border border-gold-light text-burgundy shrink-0"
                          aria-label="Copy UTR"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {duplicateUtrCount > 1 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-black text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          Duplicate UTR ({duplicateUtrCount} orders)
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gold-light/40">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase border ${payBadge.className}`}
                    >
                      <Clock className="w-3 h-3" />
                      {payBadge.label}
                    </span>

                    {order.paymentScreenshotUrl && (
                      <button
                        type="button"
                        onClick={() => handleViewProof(order)}
                        disabled={loadingProofId === order.id}
                        className="px-2.5 py-1 rounded-lg bg-cream-dark border border-gold-light text-burgundy text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        {loadingProofId === order.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Eye className="w-3 h-3" />
                        )}
                        View Proof
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gold-light/40">
                    <div className="flex items-center gap-2">
                      {order.paymentStatus !== 'paid' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmAction({ type: 'paid', order })}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Mark Paid
                        </button>
                      )}
                      {order.paymentStatus !== 'rejected' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => executePaymentDecision(order, 'rejected')}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                      )}
                    </div>

                    <select
                      value={order.status}
                      disabled={isBusy}
                      onChange={(e) =>
                        handleStatusSelectChange(order, e.target.value as OrderStatus)
                      }
                      className="min-h-[36px] text-[10px] font-black uppercase tracking-wider border border-gold-light bg-cream-dark text-burgundy rounded-lg px-2.5 py-1.5 outline-none"
                    >
                      <option value="pending">Pending</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="shipped">Shipped</option>
                      <option value="delivered">Delivered</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Orders Table */}
          <div className="hidden md:block bg-white rounded-3xl border border-gold-light overflow-hidden shadow-xl shadow-burgundy/5">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-cream-dark text-[10px] font-black uppercase tracking-widest text-stone-500 border-b border-gold-light">
                  <tr>
                    <th className="px-5 py-4">Order ID</th>
                    <th className="px-5 py-4">Customer</th>
                    <th className="px-5 py-4">Amount (Stored vs Calculated)</th>
                    <th className="px-5 py-4">UTR / Transaction ID</th>
                    <th className="px-5 py-4">Payment Status</th>
                    <th className="px-5 py-4 text-right">Verify / Order Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gold-light/30">
                  {filteredOrders.map((order) => {
                    const payBadge = getPaymentStatusBadge(order.paymentStatus);
                    const methodBadge = getPaymentMethodBadge(order.paymentMethod, order.paidTo);
                    const isBusy = updatingOrderId === order.id;
                    const storedSubtotal = Number(order.subtotal) || 0;
                    const calculatedTotal = calculateOrderTotal(order);
                    const hasAmountMismatch = Math.abs(calculatedTotal - storedSubtotal) > 0.01;
                    const duplicateUtrCount = getDuplicateUtrCount(order.utrNumber);

                    return (
                      <tr key={order.id} className="hover:bg-cream-dark/30 transition-colors">
                        <td className="px-5 py-4 align-top">
                          <span className="font-mono text-xs font-black text-burgundy block">
                            #{order.id.slice(0, 10)}
                          </span>
                          <span className="text-[11px] text-stone-500 block mt-1">
                            {new Date(order.createdAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                          <span className="text-[10px] text-stone-400 block mt-0.5">
                            {order.items.length} item{order.items.length === 1 ? '' : 's'}
                          </span>
                        </td>

                        <td className="px-5 py-4 align-top">
                          <p className="font-bold text-sm text-burgundy">
                            {order.shipping?.fullName || 'Guest'}
                          </p>
                          <p className="text-xs text-stone-600 mt-0.5">
                            {order.shipping?.email || order.userEmail}
                          </p>
                          <p className="text-[11px] font-mono text-stone-500 mt-0.5">
                            {order.shipping?.phone} • {order.shipping?.city}
                          </p>
                        </td>

                        <td className="px-5 py-4 align-top">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="font-sans font-black text-sm text-burgundy tabular-nums">
                              {formatINR(storedSubtotal)}
                            </span>
                            <span className="text-[11px] font-bold text-stone-500 tabular-nums">
                              (Calc: {formatINR(calculatedTotal)})
                            </span>
                          </div>
                          {hasAmountMismatch && (
                            <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-black text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded w-fit">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              Amount mismatch
                            </span>
                          )}
                          <div>
                            <span
                              className={`inline-block mt-1.5 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded border ${methodBadge.className}`}
                            >
                              {methodBadge.label}
                            </span>
                          </div>
                        </td>

                        <td className="px-5 py-4 align-top">
                          {order.utrNumber ? (
                            <div className="space-y-1.5">
                              <div className="inline-flex items-center gap-1.5 bg-cream-dark px-2.5 py-1 rounded-lg border border-gold-light/60">
                                <span className="font-mono text-xs font-bold text-burgundy">
                                  {order.utrNumber}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => copyUtr(order.utrNumber!)}
                                  className="text-stone-400 hover:text-burgundy"
                                  title="Copy UTR"
                                >
                                  <Copy className="w-3 h-3" />
                                </button>
                              </div>
                              {duplicateUtrCount > 1 && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-black text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded w-fit">
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  Duplicate UTR ({duplicateUtrCount} orders)
                                </span>
                              )}
                            </div>
                          ) : order.stripeSessionId ? (
                            <span className="font-mono text-[11px] text-stone-500 break-all">
                              {order.stripeSessionId.slice(0, 18)}...
                            </span>
                          ) : (
                            <span className="text-xs text-stone-400">—</span>
                          )}

                          {order.paymentScreenshotUrl && (
                            <div className="mt-1.5">
                              <button
                                type="button"
                                onClick={() => handleViewProof(order)}
                                disabled={loadingProofId === order.id}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-burgundy hover:text-gold underline underline-offset-2"
                              >
                                {loadingProofId === order.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Eye className="w-3 h-3" />
                                )}
                                View Screenshot
                              </button>
                            </div>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${payBadge.className}`}
                          >
                            {payBadge.label}
                          </span>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400 mt-1.5">
                            Delivery: {order.status}
                          </p>
                        </td>

                        <td className="px-5 py-4 align-top text-right">
                          <div className="inline-flex flex-col items-end gap-2">
                            <div className="inline-flex items-center gap-1.5">
                              {order.paymentStatus !== 'paid' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmAction({ type: 'paid', order })}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                  )}
                                  Paid
                                </button>
                              )}
                              {order.paymentStatus !== 'rejected' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => executePaymentDecision(order, 'rejected')}
                                  className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 text-xs font-bold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  Reject
                                </button>
                              )}
                            </div>

                            <select
                              value={order.status}
                              disabled={isBusy}
                              onChange={(e) =>
                                handleStatusSelectChange(order, e.target.value as OrderStatus)
                              }
                              aria-label={`Fulfillment status for order ${order.id}`}
                              className="text-[10px] font-black uppercase tracking-wider border border-gold-light bg-cream-dark text-burgundy rounded-lg px-2.5 py-1.5 outline-none cursor-pointer"
                            >
                              <option value="pending">Pending</option>
                              <option value="confirmed">Confirmed</option>
                              <option value="shipped">Shipped</option>
                              <option value="delivered">Delivered</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                          </div>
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

      {/* Confirm Paid / Confirmed Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-burgundy/65 backdrop-blur-md"
            onClick={() => setConfirmAction(null)}
          />
          <div className="relative max-w-md w-full bg-white rounded-3xl border border-gold-light p-5 sm:p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-gold-light/50 pb-3">
              <div>
                <h3 className="text-lg font-serif font-black text-burgundy">
                  {confirmAction.type === 'paid'
                    ? 'Confirm Payment Received'
                    : 'Confirm Order'}
                </h3>
                <p className="text-xs text-stone-500 font-mono mt-0.5">
                  Order #{confirmAction.order.id.slice(0, 10)} •{' '}
                  {confirmAction.order.shipping?.fullName || 'Guest'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="p-2 rounded-xl hover:bg-cream-dark text-burgundy"
                aria-label="Close confirmation dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="p-4 rounded-2xl bg-cream-dark border border-gold-light/70 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold uppercase tracking-wider text-stone-500">
                    Calculated Total
                  </span>
                  <span className="font-sans text-base font-black text-burgundy tabular-nums">
                    {formatINR(confirmCalcTotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-stone-500">Stored Subtotal</span>
                  <span className="font-sans font-bold text-stone-700 tabular-nums">
                    {formatINR(confirmStoredSubtotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs pt-2 border-t border-gold-light/50 gap-3">
                  <span className="font-bold uppercase tracking-wider text-stone-500 shrink-0">
                    UTR / Ref
                  </span>
                  <span className="font-mono font-bold text-burgundy break-all text-right">
                    {confirmAction.order.utrNumber?.trim() || 'No UTR provided'}
                  </span>
                </div>
                {confirmAction.type === 'paid' && (
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-gold-light/50">
                    <span className="text-stone-500">Loyalty Points to Award</span>
                    <span className="font-sans font-bold text-emerald-700 tabular-nums">
                      +{confirmEarnedPoints} pts
                    </span>
                  </div>
                )}
              </div>

              {confirmHasMismatch && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Amount mismatch: Stored subtotal ({formatINR(confirmStoredSubtotal)}) differs
                    from calculated total ({formatINR(confirmCalcTotal)}). Verify bank/UPI credit
                    before proceeding.
                  </span>
                </div>
              )}

              {confirmDuplicateUtrCount > 1 && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Duplicate UTR warning: This UTR appears on {confirmDuplicateUtrCount} orders.
                    Verify this payment has not already been used.
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2.5 rounded-xl bg-cream-dark hover:bg-stone-200 text-burgundy text-xs font-bold border border-gold-light transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmPendingAction()}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-sm"
              >
                <CheckCircle2 className="w-4 h-4" />
                {confirmAction.type === 'paid' ? 'Confirm Mark Paid' : 'Confirm Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Screenshot Lightbox Modal */}
      {proofModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-burgundy/65 backdrop-blur-md"
            onClick={() => setProofModal(null)}
          />
          <div className="relative max-w-lg w-full bg-white rounded-3xl border border-gold-light p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-gold-light/50 pb-3">
              <div>
                <h3 className="text-lg font-serif font-black text-burgundy">
                  Payment Screenshot
                </h3>
                <p className="text-xs text-stone-500 font-mono">
                  Order #{proofModal.orderId.slice(0, 10)}
                  {proofModal.utr ? ` • UTR: ${proofModal.utr}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProofModal(null)}
                className="p-2 rounded-xl hover:bg-cream-dark text-burgundy"
                aria-label="Close screenshot modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-cream-dark rounded-2xl p-2 border border-gold-light flex items-center justify-center max-h-[70vh] overflow-hidden">
              <img
                src={proofModal.url}
                alt="Customer Payment Screenshot"
                className="max-h-[64vh] w-auto object-contain rounded-xl"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
