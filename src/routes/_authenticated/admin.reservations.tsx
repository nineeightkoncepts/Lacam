import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { isoDate } from "@/lib/dates";
import { toFriendlyError } from "@/lib/reservation-errors";
import {
  downloadCsv,
  fetchBookings,
  guestName,
  roomLabels,
  STATUS_LABEL,
  statusClass,
  type AdminBooking,
  type BookingStatus,
} from "@/lib/admin-data";

export const Route = createFileRoute("/_authenticated/admin/reservations")({
  component: Reservations,
});

const NEXT_STATUS: { value: BookingStatus; label: string }[] = [
  { value: "confirmed", label: "Confirm" },
  { value: "checked_in", label: "Check in" },
  { value: "checked_out", label: "Check out" },
  { value: "no_show", label: "No show" },
  { value: "cancelled", label: "Cancel" },
];

function Reservations() {
  const queryClient = useQueryClient();
  const [from, setFrom] = useState(isoDate(-30));
  const [to, setTo] = useState(isoDate(90));
  const [status, setStatus] = useState<BookingStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [payFor, setPayFor] = useState<AdminBooking | null>(null);
  const [payAmount, setPayAmount] = useState("");

  const bookings = useQuery({
    queryKey: ["bookings", from, to, status],
    queryFn: () => fetchBookings({ from, to, status }),
  });

  const rows = (bookings.data ?? []).filter((b) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      b.booking_reference.toLowerCase().includes(q) ||
      guestName(b).toLowerCase().includes(q) ||
      (b.guests?.email ?? "").toLowerCase().includes(q)
    );
  });

  const changeStatus = useMutation({
    mutationFn: async (vars: { id: string; status: BookingStatus }) => {
      const { error } = await supabase.rpc("set_booking_status", {
        p_booking_id: vars.id,
        p_status: vars.status,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setFeedback({ kind: "success", text: "Reservation updated." });
      await queryClient.invalidateQueries({ queryKey: ["bookings"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setFeedback({ kind: "error", text: toFriendlyError(e.message) }),
  });

  const addPayment = useMutation({
    mutationFn: async (vars: { id: string; amount: number }) => {
      const { error } = await supabase.rpc("record_payment", {
        p_booking_id: vars.id,
        p_amount: vars.amount,
        p_method: "cash",
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setPayFor(null);
      setPayAmount("");
      setFeedback({ kind: "success", text: "Payment recorded." });
      await queryClient.invalidateQueries({ queryKey: ["bookings"] });
    },
    onError: (e: Error) => setFeedback({ kind: "error", text: toFriendlyError(e.message) }),
  });

  function exportCsv() {
    downloadCsv(
      `reservations-${from}-to-${to}.csv`,
      rows.map((b) => ({
        reference: b.booking_reference,
        guest: guestName(b),
        email: b.guests?.email ?? "",
        phone: b.guests?.phone ?? "",
        rooms: roomLabels(b),
        check_in: b.check_in,
        check_out: b.check_out,
        guests: b.number_of_guests,
        status: b.status,
        payment_status: b.payment_status,
        source: b.source,
        currency: b.currency,
        total_amount: b.total_amount,
        created_at: b.created_at,
      })),
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Reservations</h1>
          <p className="mt-1 text-sm text-muted-foreground">{rows.length} stay(s) in view</p>
        </div>
        <button
          onClick={exportCsv}
          disabled={rows.length === 0}
          className="rounded-full border border-border px-4 py-2 text-sm hover:bg-secondary disabled:opacity-50"
        >
          Export CSV
        </button>
      </div>

      <div className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-4">
        <label className="text-sm">
          <span className="text-muted-foreground">From</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
        </label>
        <label className="text-sm">
          <span className="text-muted-foreground">To</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2" />
        </label>
        <label className="text-sm">
          <span className="text-muted-foreground">Status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as BookingStatus | "all")}
            className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
          >
            <option value="all">All</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-muted-foreground">Search</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, email or reference"
            className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
          />
        </label>
      </div>

      {feedback && (
        <p
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.kind === "error"
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-border bg-accent text-accent-foreground"
          }`}
        >
          {feedback.text}
        </p>
      )}

      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Reference</th>
              <th className="px-4 py-3">Guest</th>
              <th className="px-4 py-3">Stay</th>
              <th className="px-4 py-3">Rooms</th>
              <th className="px-4 py-3">Total</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {bookings.isLoading && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-muted-foreground">
                  Loading reservations…
                </td>
              </tr>
            )}
            {!bookings.isLoading && rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-muted-foreground">
                  No reservations match these filters.
                </td>
              </tr>
            )}
            {rows.map((b) => (
              <tr key={b.id} className="align-top">
                <td className="px-4 py-3 font-medium">{b.booking_reference}</td>
                <td className="px-4 py-3">
                  {guestName(b)}
                  <br />
                  <span className="text-xs text-muted-foreground">{b.guests?.email ?? b.guests?.phone ?? "—"}</span>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {b.check_in} → {b.check_out}
                </td>
                <td className="px-4 py-3">{roomLabels(b)}</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {b.currency} {Number(b.total_amount).toFixed(2)}
                  <br />
                  <span className="text-xs text-muted-foreground">{b.payment_status}</span>
                </td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(b.status)}`}>
                    {STATUS_LABEL[b.status]}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {NEXT_STATUS.filter((s) => s.value !== b.status).map((s) => (
                      <button
                        key={s.value}
                        disabled={changeStatus.isPending}
                        onClick={() => changeStatus.mutate({ id: b.id, status: s.value })}
                        className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-secondary disabled:opacity-50"
                      >
                        {s.label}
                      </button>
                    ))}
                    <button
                      onClick={() => {
                        setPayFor(b);
                        setPayAmount(String(b.total_amount));
                      }}
                      className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-secondary"
                    >
                      Payment
                    </button>
                    {b.guests?.phone && (
                      <a
                        href={`https://wa.me/${b.guests.phone.replace(/[^\d]/g, "")}?text=${encodeURIComponent(
                          `Hello ${b.guests?.first_name ?? ""}, this is Lacam Lodge. Your reservation ${b.booking_reference} is confirmed for ${b.check_in} to ${b.check_out}.`,
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-primary px-2.5 py-1 text-xs text-primary hover:bg-primary/10"
                      >
                        WhatsApp
                      </a>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {payFor && (
        <div className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-display text-xl">Record payment · {payFor.booking_reference}</h2>
          <form
            className="mt-3 flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              addPayment.mutate({ id: payFor.id, amount: Number(payAmount) });
            }}
          >
            <label className="text-sm">
              <span className="text-muted-foreground">Amount ({payFor.currency})</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="mt-1 w-40 rounded-lg border border-input bg-background px-3 py-2"
                required
              />
            </label>
            <button
              type="submit"
              disabled={addPayment.isPending}
              className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              Save payment
            </button>
            <button type="button" onClick={() => setPayFor(null)} className="text-sm text-muted-foreground hover:underline">
              Cancel
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
