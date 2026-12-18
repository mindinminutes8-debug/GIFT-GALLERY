import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Loader2,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { copyToClipboardSafely, resolvePaymentScreenshotUrl } from '../../services/paymentService';
import { updateAdminOrderStatus, verifyAdminPayment } from '../../services/supabaseApiService';
import { Order, OrderStatus, PaymentVerificationStatus } from '../../types/store';
import { formatINR } from '../../utils/formatters';

interface OrdersPanelProps {
  orders: Order[];
  loadingOrders?: boolean;
  ordersError?: string | null;
  onReload: () => Promise<void>;
}

interface PendingPaymentAction {
  type: 'paid' | 'rejected';
  order: Order;
}

interface TrackingEditState {
  order: Order;
  orderStatus: OrderStatus;
  courierName: string;
  trackingNumber: string;
  estimatedDeliveryDate: string;
  location: string;
  note: string;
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
    case 'refunded':
      return {
        label: 'Refunded',
        className: 'bg-stone-100 text-stone-700 border-stone-300',
      };
    case 'pending_verification':
      return {
        label: 'Pending Verification',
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
    case 'UPI':
      return {
        label:
          paidTo === 'alternate'
            ? 'UPI • Alternate'
            : paidTo === 'primary'
              ? 'UPI • Primary'
              : 'UPI',
        className:
          paidTo === 'alternate'
            ? 'bg-amber-100 text-amber-900 border-amber-200'
            : 'bg-blue-100 text-blue-800 border-blue-200',
      };
    case 'COD':
      return {
        label: 'Cash on Delivery',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    default:
      return {
        label: String(method || 'Online'),
        className: 'bg-stone-100 text-stone-700 border-stone-200',
      };
  }
}

export const OrdersPanel: React.FC<OrdersPanelProps> = ({
  orders,
  loadingOrders = false,
  ordersError = null,
  onReload,
}) => {
  const { showToast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'paid' | 'rejected'>('all');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  const [paymentModal, setPaymentModal] = useState<PendingPaymentAction | null>(null);
  const [paymentAdminNote, setPaymentAdminNote] = useState('');
  const [codCollectedInput, setCodCollectedInput] = useState('');

  const [trackingModal, setTrackingModal] = useState<TrackingEditState | null>(null);

  const [proofModal, setProofModal] = useState<{
    orderLabel: string;
    utr?: string;
    url: string;
  } | null>(null);
  const [loadingProofId, setLoadingProofId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const pending = orders.filter(
      (o) => !o.paymentStatus || o.paymentStatus === 'pending' || o.paymentStatus === 'pending_verification'
    ).length;
    const paid = orders.filter((o) => o.paymentStatus === 'paid').length;
    const rejected = orders.filter(
      (o) => o.paymentStatus === 'rejected' || o.paymentStatus === 'failed'
    ).length;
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
      } else if (
        statusFilter === 'rejected' &&
        order.paymentStatus !== 'rejected' &&
        order.paymentStatus !== 'failed'
      ) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches =
          (order.orderNumber || '').toLowerCase().includes(q) ||
          order.id.toLowerCase().includes(q) ||
          (order.shipping?.fullName || '').toLowerCase().includes(q) ||
          (order.shipping?.email || order.userEmail || '').toLowerCase().includes(q) ||
          (order.shipping?.phone || '').toLowerCase().includes(q) ||
          (order.utrNumber || '').toLowerCase().includes(q) ||
          (order.trackingNumber || '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [orders, statusFilter, searchQuery]);

  const openPaymentModal = (type: 'paid' | 'rejected', order: Order) => {
    setPaymentModal({ type, order });
    setPaymentAdminNote(order.adminPaymentNote || '');
    setCodCollectedInput(
      order.paymentMethod === 'COD' ? String(order.codCollectedAmount ?? order.subtotal) : ''
    );
  };

  const executePaymentDecision = async () => {
    if (!paymentModal) return;
    const { type, order } = paymentModal;
    const displayId = order.orderNumber || `#${order.id.slice(0, 8)}`;

    if (!order.paymentId) {
      showToast(`Missing payment record ID for ${displayId}.`, 'error');
      return;
    }

    let codAmount: number | undefined;
    if (type === 'paid' && order.paymentMethod === 'COD' && codCollectedInput.trim() !== '') {
      const parsed = Number(codCollectedInput);
      if (!Number.isFinite(parsed) || parsed < 0) {
        showToast('Enter a valid COD collected amount.', 'error');
        return;
      }
      codAmount = parsed;
    }

    setUpdatingOrderId(order.id);
    setPaymentModal(null);
    try {
      await verifyAdminPayment(order.paymentId, {
        paymentStatus: type,
        ...(paymentAdminNote.trim() ? { adminNote: paymentAdminNote.trim() } : {}),
        ...(codAmount !== undefined ? { codCollectedAmount: codAmount } : {}),
      });
      await onReload();
      showToast(
        type === 'paid'
          ? `Order ${displayId} marked Paid & Confirmed`
          : `Order ${displayId} payment marked Rejected (stock & redeemed points restored)`,
        type === 'paid' ? 'success' : 'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to verify payment.', 'error');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const executeOrderStatusChange = async (
    order: Order,
    nextStatus: OrderStatus,
    extra?: {
      courierName?: string;
      trackingNumber?: string;
      estimatedDeliveryDate?: string;
      location?: string;
      note?: string;
    }
  ) => {
    setUpdatingOrderId(order.id);
    const displayId = order.orderNumber || `#${order.id.slice(0, 8)}`;
    try {
      await updateAdminOrderStatus(order.id, {
        orderStatus: nextStatus,
        ...(extra?.courierName !== undefined ? { courierName: extra.courierName } : {}),
        ...(extra?.trackingNumber !== undefined ? { trackingNumber: extra.trackingNumber } : {}),
        ...(extra?.estimatedDeliveryDate
          ? { estimatedDeliveryDate: extra.estimatedDeliveryDate }
          : {}),
        ...(extra?.location ? { location: extra.location } : {}),
        ...(extra?.note ? { note: extra.note } : {}),
      });
      await onReload();
      showToast(`Order ${displayId} updated to ${nextStatus.replace(/_/g, ' ')}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update order status.', 'error');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleQuickStatusSelect = (order: Order, nextStatus: OrderStatus) => {
    if (nextStatus === order.status) return;
    void executeOrderStatusChange(order, nextStatus);
  };

  const openTrackingModal = (order: Order) => {
    setTrackingModal({
      order,
      orderStatus: order.status,
      courierName: order.courierName || '',
      trackingNumber: order.trackingNumber || '',
      estimatedDeliveryDate: order.deliveryDate ? order.deliveryDate.slice(0, 10) : '',
      location: '',
      note: '',
    });
  };

  const handleSaveTrackingModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackingModal) return;
    const target = trackingModal;
    setTrackingModal(null);
    await executeOrderStatusChange(target.order, target.orderStatus, {
      courierName: target.courierName.trim(),
      trackingNumber: target.trackingNumber.trim(),
      estimatedDeliveryDate: target.estimatedDeliveryDate.trim() || undefined,
      location: target.location.trim() || undefined,
      note: target.note.trim() || undefined,
    });
  };

  const handleViewProof = async (order: Order) => {
    const rawUrl = order.paymentScreenshotUrl?.trim();
    if (!rawUrl) return;
    setLoadingProofId(order.id);
    try {
      const resolved = rawUrl.startsWith('proof:')
        ? await resolvePaymentScreenshotUrl(rawUrl)
        : null;
      if (!resolved) {
        showToast('Payment screenshot unavailable.', 'error');
        return;
      }
      setProofModal({
        orderLabel: order.orderNumber || `#${order.id.slice(0, 10)}`,
        utr: order.utrNumber,
        url: resolved,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load payment proof.', 'error');
    } finally {
      setLoadingProofId(null);
    }
  };

  const copyUtr = async (utr: string) => {
    const ok = await copyToClipboardSafely(utr);
    showToast(
      ok ? 'UTR / Transaction ID copied' : 'Could not copy UTR automatically.',
      ok ? 'success' : 'error'
    );
  };

  const modalOrder = paymentModal?.order;
  const modalDuplicateUtrCount = modalOrder ? getDuplicateUtrCount(modalOrder.utrNumber) : 0;

  return (
    <div className="space-y-6">
      {ordersError && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-red-800 text-xs sm:text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <div>
              <p className="font-bold">Could not load Supabase orders</p>
              <p className="text-xs text-red-700 mt-0.5">{ordersError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onReload()}
            className="px-4 py-2 rounded-xl bg-white border border-red-200 text-red-700 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-red-100 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Filters & Search Toolbar */}
      <div className="bg-white rounded-2xl sm:rounded-3xl border border-gold-light p-4 sm:p-6 shadow-xl shadow-burgundy/5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search Order No., Customer, Phone, UTR, Tracking..."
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
            <button
              type="button"
              onClick={() => void onReload()}
              disabled={loadingOrders}
              className="px-3.5 py-2 rounded-xl text-xs font-bold border border-gold-light bg-white hover:bg-cream-dark text-burgundy inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOrders ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {loadingOrders && orders.length === 0 ? (
        <div className="bg-white rounded-3xl border border-gold-light p-12 text-center space-y-3 shadow-xl shadow-burgundy/5">
          <Loader2 className="w-8 h-8 animate-spin text-burgundy mx-auto" />
          <p className="text-xs font-bold text-stone-500">Loading Supabase orders...</p>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white rounded-3xl border border-gold-light p-12 text-center space-y-3 shadow-xl shadow-burgundy/5">
          <ShoppingBag className="w-10 h-10 text-gold mx-auto" />
          <h3 className="text-lg font-serif font-bold text-burgundy">No Matching Orders</h3>
          <p className="text-xs text-stone-500">
            {orders.length === 0
              ? 'Customer orders placed via checkout will appear here.'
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
              const duplicateUtrCount = getDuplicateUtrCount(order.utrNumber);
              const displayId = order.orderNumber || `#${order.id.slice(0, 10)}`;

              return (
                <div
                  key={order.id}
                  className="bg-white rounded-2xl border border-gold-light p-4 shadow-md space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-black text-burgundy">
                        {displayId}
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
                        {formatINR(order.subtotal)}
                      </p>
                      {order.pointsDiscount && order.pointsDiscount > 0 ? (
                        <p className="text-[10px] font-bold text-emerald-700 tabular-nums">
                          Saved {formatINR(order.pointsDiscount)} ({order.pointsRedeemed} pts)
                        </p>
                      ) : null}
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
                          onClick={() => void copyUtr(order.utrNumber!)}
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

                    <div className="flex items-center gap-2">
                      {order.paymentScreenshotUrl && (
                        <button
                          type="button"
                          onClick={() => void handleViewProof(order)}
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
                      <button
                        type="button"
                        onClick={() => openTrackingModal(order)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-gold-light text-burgundy text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Truck className="w-3 h-3" /> Tracking
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gold-light/40">
                    <div className="flex items-center gap-2">
                      {order.paymentStatus !== 'paid' && order.status !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openPaymentModal('paid', order)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Mark Paid
                        </button>
                      )}
                      {order.paymentStatus !== 'rejected' &&
                        order.paymentStatus !== 'failed' &&
                        order.paymentStatus !== 'paid' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openPaymentModal('rejected', order)}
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
                        handleQuickStatusSelect(order, e.target.value as OrderStatus)
                      }
                      className="min-h-[36px] text-[10px] font-black uppercase tracking-wider border border-gold-light bg-cream-dark text-burgundy rounded-lg px-2.5 py-1.5 outline-none"
                    >
                      <option value="pending">Pending</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="packed">Packed</option>
                      <option value="shipped">Shipped</option>
                      <option value="out_for_delivery">Out for Delivery</option>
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
                    <th className="px-5 py-4">Order No.</th>
                    <th className="px-5 py-4">Customer</th>
                    <th className="px-5 py-4">Server Total &amp; Method</th>
                    <th className="px-5 py-4">UTR / Proof</th>
                    <th className="px-5 py-4">Payment &amp; Fulfillment</th>
                    <th className="px-5 py-4 text-right">Verify / Update</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gold-light/30">
                  {filteredOrders.map((order) => {
                    const payBadge = getPaymentStatusBadge(order.paymentStatus);
                    const methodBadge = getPaymentMethodBadge(order.paymentMethod, order.paidTo);
                    const isBusy = updatingOrderId === order.id;
                    const duplicateUtrCount = getDuplicateUtrCount(order.utrNumber);
                    const displayId = order.orderNumber || `#${order.id.slice(0, 10)}`;

                    return (
                      <tr key={order.id} className="hover:bg-cream-dark/30 transition-colors">
                        <td className="px-5 py-4 align-top">
                          <span className="font-mono text-xs font-black text-burgundy block">
                            {displayId}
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
                            {order.shipping?.fullName || 'Customer'}
                          </p>
                          <p className="text-xs text-stone-600 mt-0.5">
                            {order.shipping?.email || order.userEmail}
                          </p>
                          <p className="text-[11px] font-mono text-stone-500 mt-0.5">
                            {order.shipping?.phone} • {order.shipping?.city}
                          </p>
                        </td>

                        <td className="px-5 py-4 align-top">
                          <span className="font-sans font-black text-sm text-burgundy tabular-nums block">
                            {formatINR(order.subtotal)}
                          </span>
                          {order.pointsDiscount && order.pointsDiscount > 0 ? (
                            <span className="text-[10px] font-bold text-emerald-700 block mt-0.5 tabular-nums">
                              -{formatINR(order.pointsDiscount)} ({order.pointsRedeemed} pts)
                            </span>
                          ) : null}
                          <div className="mt-1.5">
                            <span
                              className={`inline-block text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded border ${methodBadge.className}`}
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
                                  onClick={() => void copyUtr(order.utrNumber!)}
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
                          ) : (
                            <span className="text-xs text-stone-400">—</span>
                          )}

                          {order.paymentScreenshotUrl && (
                            <div className="mt-1.5">
                              <button
                                type="button"
                                onClick={() => void handleViewProof(order)}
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
                          <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500 mt-1.5">
                            Order: {order.status.replace(/_/g, ' ')}
                          </p>
                          {(order.courierName || order.trackingNumber) && (
                            <p className="text-[10px] font-mono text-stone-500 mt-0.5 truncate max-w-[160px]">
                              {[order.courierName, order.trackingNumber].filter(Boolean).join(' • ')}
                            </p>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top text-right">
                          <div className="inline-flex flex-col items-end gap-2">
                            <div className="inline-flex items-center gap-1.5">
                              {order.paymentStatus !== 'paid' && order.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => openPaymentModal('paid', order)}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                  )}
                                  Mark Paid
                                </button>
                              )}
                              {order.paymentStatus !== 'rejected' &&
                                order.paymentStatus !== 'failed' &&
                                order.paymentStatus !== 'paid' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => openPaymentModal('rejected', order)}
                                    className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 text-xs font-bold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    Reject
                                  </button>
                                )}
                            </div>

                            <div className="inline-flex items-center gap-1.5">
                              <select
                                value={order.status}
                                disabled={isBusy}
                                onChange={(e) =>
                                  handleQuickStatusSelect(order, e.target.value as OrderStatus)
                                }
                                aria-label={`Fulfillment status for order ${displayId}`}
                                className="text-[10px] font-black uppercase tracking-wider border border-gold-light bg-cream-dark text-burgundy rounded-lg px-2.5 py-1.5 outline-none cursor-pointer"
                              >
                                <option value="pending">Pending</option>
                                <option value="confirmed">Confirmed</option>
                                <option value="packed">Packed</option>
                                <option value="shipped">Shipped</option>
                                <option value="out_for_delivery">Out for Delivery</option>
                                <option value="delivered">Delivered</option>
                                <option value="cancelled">Cancelled</option>
                              </select>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openTrackingModal(order)}
                                title="Edit courier, tracking & notes"
                                className="px-2.5 py-1.5 rounded-lg border border-gold-light bg-white hover:bg-cream-dark text-burgundy text-[10px] font-black uppercase inline-flex items-center gap-1"
                              >
                                <Truck className="w-3 h-3" />
                                Track
                              </button>
                            </div>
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

      {/* Payment Verification Modal (Mark Paid / Reject) */}
      {paymentModal && modalOrder && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-burgundy/65 backdrop-blur-md"
            onClick={() => setPaymentModal(null)}
          />
          <div className="relative max-w-md w-full bg-white rounded-3xl border border-gold-light p-5 sm:p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-gold-light/50 pb-3">
              <div>
                <h3 className="text-lg font-serif font-black text-burgundy">
                  {paymentModal.type === 'paid'
                    ? 'Confirm Payment Received'
                    : 'Reject Payment & Cancel Order'}
                </h3>
                <p className="text-xs text-stone-500 font-mono mt-0.5">
                  {modalOrder.orderNumber || `#${modalOrder.id.slice(0, 10)}`} •{' '}
                  {modalOrder.shipping?.fullName || 'Customer'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModal(null)}
                className="p-2 rounded-xl hover:bg-cream-dark text-burgundy"
                aria-label="Close payment verification modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="p-4 rounded-2xl bg-cream-dark border border-gold-light/70 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold uppercase tracking-wider text-stone-500">
                    Order Total ({modalOrder.paymentMethod})
                  </span>
                  <span className="font-sans text-base font-black text-burgundy tabular-nums">
                    {formatINR(modalOrder.subtotal)}
                  </span>
                </div>
                {modalOrder.originalSubtotal !== undefined &&
                  modalOrder.originalSubtotal !== modalOrder.subtotal && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-stone-500">Items Subtotal</span>
                      <span className="font-sans font-bold text-stone-700 tabular-nums">
                        {formatINR(modalOrder.originalSubtotal)}
                      </span>
                    </div>
                  )}
                {modalOrder.paymentMethod === 'UPI' && (
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-gold-light/50 gap-3">
                    <span className="font-bold uppercase tracking-wider text-stone-500 shrink-0">
                      UTR / Ref
                    </span>
                    <span className="font-mono font-bold text-burgundy break-all text-right">
                      {modalOrder.utrNumber?.trim() || 'No UTR provided'}
                    </span>
                  </div>
                )}
                {paymentModal.type === 'paid' && (
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-gold-light/50">
                    <span className="text-stone-500">Loyalty Points to Award</span>
                    <span className="font-sans font-bold text-emerald-700 tabular-nums">
                      +{modalOrder.pointsEarned || 0} pts
                    </span>
                  </div>
                )}
              </div>

              {paymentModal.type === 'paid' && modalOrder.paymentMethod === 'COD' && (
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                    COD Cash / Payment Collected (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={codCollectedInput}
                    onChange={(e) => setCodCollectedInput(e.target.value)}
                    className="input-field h-11 text-sm font-mono"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                  Admin Note (Optional)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  placeholder={
                    paymentModal.type === 'paid'
                      ? 'e.g. Verified in Paytm business ledger'
                      : 'e.g. UTR not found in bank statement'
                  }
                  value={paymentAdminNote}
                  onChange={(e) => setPaymentAdminNote(e.target.value)}
                  className="input-field h-11 text-xs"
                />
              </div>

              {paymentModal.type === 'rejected' && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
                  Rejecting this payment automatically cancels the order, restores product stock, and refunds any redeemed loyalty points.
                </div>
              )}

              {modalDuplicateUtrCount > 1 && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Duplicate UTR warning: This UTR appears on {modalDuplicateUtrCount} orders.
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPaymentModal(null)}
                className="px-4 py-2.5 rounded-xl bg-cream-dark hover:bg-stone-200 text-burgundy text-xs font-bold border border-gold-light transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void executePaymentDecision()}
                className={`px-5 py-2.5 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-sm ${
                  paymentModal.type === 'paid'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {paymentModal.type === 'paid' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> Confirm Mark Paid
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4" /> Confirm Reject
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tracking & Fulfillment Status Modal */}
      {trackingModal && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-burgundy/65 backdrop-blur-md"
            onClick={() => setTrackingModal(null)}
          />
          <form
            onSubmit={(e) => void handleSaveTrackingModal(e)}
            className="relative max-w-md w-full bg-white rounded-3xl border border-gold-light p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-gold-light/50 pb-3">
              <div>
                <h3 className="text-lg font-serif font-black text-burgundy">
                  Update Order &amp; Tracking
                </h3>
                <p className="text-xs text-stone-500 font-mono mt-0.5">
                  {trackingModal.order.orderNumber || `#${trackingModal.order.id.slice(0, 10)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrackingModal(null)}
                className="p-2 rounded-xl hover:bg-cream-dark text-burgundy"
                aria-label="Close tracking dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                  Order Status
                </label>
                <select
                  value={trackingModal.orderStatus}
                  onChange={(e) =>
                    setTrackingModal((prev) =>
                      prev ? { ...prev, orderStatus: e.target.value as OrderStatus } : prev
                    )
                  }
                  className="input-field h-11 text-xs font-bold uppercase"
                >
                  <option value="pending">Pending</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="packed">Packed</option>
                  <option value="shipped">Shipped</option>
                  <option value="out_for_delivery">Out for Delivery</option>
                  <option value="delivered">Delivered</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                    Courier Name
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    placeholder="e.g. Delhivery / BlueDart"
                    value={trackingModal.courierName}
                    onChange={(e) =>
                      setTrackingModal((prev) =>
                        prev ? { ...prev, courierName: e.target.value } : prev
                      )
                    }
                    className="input-field h-11 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                    Tracking Number
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    placeholder="e.g. DLVR9823412"
                    value={trackingModal.trackingNumber}
                    onChange={(e) =>
                      setTrackingModal((prev) =>
                        prev ? { ...prev, trackingNumber: e.target.value } : prev
                      )
                    }
                    className="input-field h-11 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                    Estimated Delivery
                  </label>
                  <input
                    type="date"
                    value={trackingModal.estimatedDeliveryDate}
                    onChange={(e) =>
                      setTrackingModal((prev) =>
                        prev ? { ...prev, estimatedDeliveryDate: e.target.value } : prev
                      )
                    }
                    className="input-field h-11 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                    Location (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    placeholder="e.g. Mumbai Hub"
                    value={trackingModal.location}
                    onChange={(e) =>
                      setTrackingModal((prev) =>
                        prev ? { ...prev, location: e.target.value } : prev
                      )
                    }
                    className="input-field h-11 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                  Timeline Update Note (Optional)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  placeholder="Shown to customer on Track Order page"
                  value={trackingModal.note}
                  onChange={(e) =>
                    setTrackingModal((prev) => (prev ? { ...prev, note: e.target.value } : prev))
                  }
                  className="input-field h-11 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setTrackingModal(null)}
                className="px-4 py-2.5 rounded-xl bg-cream-dark hover:bg-stone-200 text-burgundy text-xs font-bold border border-gold-light"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-burgundy hover:bg-burgundy-light text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4 text-gold" />
                Save Tracking
              </button>
            </div>
          </form>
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
                  {proofModal.orderLabel}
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
