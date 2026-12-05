import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Clock,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import {
  deleteAdminAppointment,
  fetchAdminAppointments,
  updateAdminAppointmentStatus,
} from '../../services/supabaseApiService';
import { AppointmentStatus, BookingAppointment } from '../../types/store';

const STATUS_BADGE: Record<AppointmentStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-blue-50 text-blue-800 border-blue-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

export const AppointmentsPanel: React.FC = () => {
  const { showToast } = useToast();
  const [appointments, setAppointments] = useState<BookingAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AppointmentStatus>('all');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadAppointments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAdminAppointments();
      setAppointments(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load appointments.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return appointments.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.customerName.toLowerCase().includes(q) ||
        a.customerEmail.toLowerCase().includes(q) ||
        a.customerPhone.toLowerCase().includes(q) ||
        a.bookingCode.toLowerCase().includes(q) ||
        a.appointmentType.toLowerCase().includes(q)
      );
    });
  }, [appointments, searchTerm, statusFilter]);

  const handleStatusChange = async (id: string, status: AppointmentStatus) => {
    setUpdatingId(id);
    try {
      const updated = await updateAdminAppointmentStatus(id, status);
      setAppointments((prev) => prev.map((a) => (a.id === id ? updated : a)));
      showToast(`Appointment status updated to ${status}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await deleteAdminAppointment(id);
      setAppointments((prev) => prev.filter((a) => a.id !== id));
      setConfirmDeleteId(null);
      showToast('Appointment deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete appointment.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl sm:rounded-[32px] border border-gold-light p-5 sm:p-6 shadow-xl shadow-burgundy/5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-serif font-bold text-burgundy">
              Booking Appointments
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Manage customer consultation bookings stored in your Supabase database.
            </p>
          </div>
          <button
            type="button"
            onClick={loadAppointments}
            disabled={loading}
            className="h-10 px-4 rounded-xl bg-cream-dark hover:bg-gold/20 border border-gold-light text-burgundy text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by customer, booking code, phone, or consultation type..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-cream-dark border border-gold-light text-xs font-medium text-burgundy outline-none focus:border-burgundy"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AppointmentStatus)}
            className="h-11 px-3.5 rounded-xl bg-cream-dark border border-gold-light text-xs font-bold text-burgundy outline-none"
          >
            <option value="all">All Status ({appointments.length})</option>
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex items-start gap-3 text-amber-900 text-xs sm:text-sm">
          <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Unable to fetch appointments from Supabase</p>
            <p className="text-amber-800">{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-gold-light rounded-2xl sm:rounded-[32px] p-12 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-burgundy mx-auto" />
          <p className="text-xs font-bold text-stone-500 mt-3">Loading appointments...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-gold-light rounded-2xl sm:rounded-[32px] p-10 text-center space-y-3">
          <div className="w-14 h-14 bg-cream-dark rounded-2xl flex items-center justify-center mx-auto text-gold border border-gold-light">
            <Calendar className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-serif font-bold text-burgundy">No Appointments Found</h3>
          <p className="text-xs text-stone-500 max-w-sm mx-auto">
            {appointments.length === 0
              ? 'Customer bookings submitted from the Book an Appointment page will appear here.'
              : 'No bookings match your current search or status filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((apt) => (
            <div
              key={apt.id}
              className="bg-white border border-gold-light rounded-2xl p-5 shadow-xs space-y-4"
            >
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-black text-burgundy bg-cream-dark px-2.5 py-0.5 rounded-lg border border-gold-light/80">
                      {apt.bookingCode}
                    </span>
                    <span
                      className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-md border ${STATUS_BADGE[apt.status]}`}
                    >
                      {apt.status}
                    </span>
                    <span className="text-xs font-bold text-gold">{apt.appointmentType}</span>
                  </div>
                  <h3 className="text-base font-serif font-bold text-burgundy">
                    {apt.customerName}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-600">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-gold" />
                      <strong>{apt.preferredDate}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-gold" />
                      {apt.preferredTime}
                    </span>
                    <a
                      href={`tel:${apt.customerPhone}`}
                      className="inline-flex items-center gap-1.5 hover:text-burgundy"
                    >
                      <Phone className="w-3.5 h-3.5 text-stone-400" />
                      {apt.customerPhone}
                    </a>
                    <a
                      href={`mailto:${apt.customerEmail}`}
                      className="inline-flex items-center gap-1.5 hover:text-burgundy"
                    >
                      <Mail className="w-3.5 h-3.5 text-stone-400" />
                      {apt.customerEmail}
                    </a>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={apt.status}
                    disabled={updatingId === apt.id}
                    onChange={(e) =>
                      handleStatusChange(apt.id, e.target.value as AppointmentStatus)
                    }
                    className="h-9 px-3 rounded-lg bg-cream-dark border border-gold-light text-xs font-bold text-burgundy outline-none"
                    aria-label={`Update status for ${apt.bookingCode}`}
                  >
                    <option value="pending">Pending</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>

                  {confirmDeleteId === apt.id ? (
                    <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg">
                      <button
                        type="button"
                        disabled={deletingId === apt.id}
                        onClick={() => handleDelete(apt.id)}
                        className="px-2 py-0.5 bg-red-600 text-white rounded text-[11px] font-bold hover:bg-red-700"
                      >
                        {deletingId === apt.id ? '...' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-1.5 py-0.5 text-[11px] font-bold text-stone-600"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(apt.id)}
                      className="h-9 w-9 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors"
                      aria-label={`Delete appointment ${apt.bookingCode}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {(apt.occasion || apt.estimatedBudget || apt.notes) && (
                <div className="pt-3 border-t border-gold-light/40 text-xs text-stone-600 space-y-1.5">
                  <div className="flex flex-wrap gap-x-5 gap-y-1">
                    {apt.occasion && (
                      <span>
                        <strong className="text-stone-800">Occasion:</strong> {apt.occasion}
                      </span>
                    )}
                    {apt.estimatedBudget && (
                      <span>
                        <strong className="text-stone-800">Budget:</strong> {apt.estimatedBudget}
                      </span>
                    )}
                  </div>
                  {apt.notes && (
                    <p className="bg-cream-dark/70 rounded-xl px-3 py-2 text-stone-700 leading-relaxed">
                      {apt.notes}
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
