import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { isoDate, nightsBetween } from "@/lib/dates";
import {
  downloadCsv,
  fetchBookings,
  fetchPayments,
  fetchRooms,
  guestName,
  roomLabels,
} from "@/lib/admin-data";

export const Route = createFileRoute("/_authenticated/admin/reports")({
  component: Reports,
});

function Reports() {
  const [from, setFrom] = useState(isoDate(-30));
  const [to, setTo] = useState(isoDate(0));

  const bookings = useQuery({
    queryKey: ["report-bookings", from, to],
    queryFn: () => fetchBookings({ from, to }),
  });
  const payments = useQuery({
    queryKey: ["report-payments", from, to],
    queryFn: () => fetchPayments(from, to),
  });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: fetchRooms });

  const stats = useMemo(() => {
    const active = (bookings.data ?? []).filter(
      (b) => !["cancelled", "no_show", "expired"].includes(b.status),
    );
    const periodNights = Math.max(1, nightsBetween(from, to));
    const roomCount = Math.max(1, (rooms.data ?? []).length);
    let soldNights = 0;
    let roomRevenue = 0;
    for (const b of active) {
      const overlapStart = b.check_in > from ? b.check_in : from;
      const overlapEnd = b.check_out < to ? b.check_out : to;
      const n = Math.max(0, nightsBetween(overlapStart, overlapEnd));
      soldNights += n * b.booking_rooms.length;
      roomRevenue += Number(b.total_amount);
    }
    const collected = (payments.data ?? [])
      .filter((p) => p.status === "paid")
      .reduce((sum, p) => sum + Number(p.amount), 0);
    const cancelled = (bookings.data ?? []).length - active.length;
    return {
      bookings: active.length,
      cancelled,
      soldNights,
      occupancy: Math.round((soldNights / (roomCount * periodNights)) * 1000) / 10,
      roomRevenue,
      collected,
      adr: soldNights > 0 ? roomRevenue / soldNights : 0,
      currency: active[0]?.currency ?? "USD",
    };
  }, [bookings.data, payments.data, rooms.data, from, to]);

  const bySource = useMemo(() => {
    const map = new Map<string, { bookings: number; revenue: number }>();
    for (const b of bookings.data ?? []) {
      const cur = map.get(b.source) ?? { bookings: 0, revenue: 0 };
      cur.bookings += 1;
      cur.revenue += Number(b.total_amount);
      map.set(b.source, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].revenue - a[1].revenue);
  }, [bookings.data]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Reports &amp; exports</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Performance for {from} → {to}
          </p>
        </div>
        <div className="flex gap-3">
          <label className="text-sm">
            <span className="text-muted-foreground">From</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 block rounded-lg border border-input bg-background px-3 py-2" />
          </label>
          <label className="text-sm">
            <span className="text-muted-foreground">To</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block rounded-lg border border-input bg-background px-3 py-2" />
          </label>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Reservations", value: String(stats.bookings), hint: `${stats.cancelled} cancelled` },
          { label: "Room nights sold", value: String(stats.soldNights), hint: `${stats.occupancy}% occupancy` },
          {
            label: "Booked value",
            value: `${stats.currency} ${stats.roomRevenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}`,
            hint: `ADR ${stats.adr.toFixed(2)}`,
          },
          {
            label: "Payments collected",
            value: `${stats.currency} ${stats.collected.toLocaleString(undefined, { maximumFractionDigits: 0 })}`,
            hint: `${(payments.data ?? []).length} transactions`,
          },
        ].map((m) => (
          <div key={m.label} className="rounded-2xl border border-border bg-card p-5">
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">{m.label}</p>
            <p className="mt-2 font-display text-2xl tracking-tight">{m.value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{m.hint}</p>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-border bg-card">
        <h2 className="border-b border-border px-5 py-4 font-display text-xl">Channel mix</h2>
        {bySource.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">No reservations in this period.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-5 py-2">Source</th>
                <th className="px-5 py-2">Reservations</th>
                <th className="px-5 py-2">Booked value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {bySource.map(([source, v]) => (
                <tr key={source}>
                  <td className="px-5 py-3 capitalize">{source.replace(/_/g, " ")}</td>
                  <td className="px-5 py-3">{v.bookings}</td>
                  <td className="px-5 py-3">
                    {stats.currency} {v.revenue.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="font-display text-xl">Exports</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Downloads are generated from the selected period and open in any spreadsheet tool.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            onClick={() =>
              downloadCsv(
                `reservations-${from}-${to}.csv`,
                (bookings.data ?? []).map((b) => ({
                  reference: b.booking_reference,
                  guest: guestName(b),
                  email: b.guests?.email ?? "",
                  rooms: roomLabels(b),
                  check_in: b.check_in,
                  check_out: b.check_out,
                  nights: nightsBetween(b.check_in, b.check_out),
                  guests: b.number_of_guests,
                  status: b.status,
                  payment_status: b.payment_status,
                  source: b.source,
                  currency: b.currency,
                  total_amount: b.total_amount,
                })),
              )
            }
            disabled={(bookings.data ?? []).length === 0}
            className="rounded-full border border-border px-4 py-2 text-sm hover:bg-secondary disabled:opacity-50"
          >
            Reservations CSV
          </button>
          <button
            onClick={() =>
              downloadCsv(
                `payments-${from}-${to}.csv`,
                (payments.data ?? []).map((p) => ({
                  booking: p.bookings?.booking_reference ?? p.booking_id,
                  amount: p.amount,
                  currency: p.currency,
                  status: p.status,
                  method: p.payment_method ?? "",
                  paid_at: p.paid_at ?? "",
                  created_at: p.created_at,
                })),
              )
            }
            disabled={(payments.data ?? []).length === 0}
            className="rounded-full border border-border px-4 py-2 text-sm hover:bg-secondary disabled:opacity-50"
          >
            Payments CSV
          </button>
          <button
            onClick={() =>
              downloadCsv(`occupancy-${from}-${to}.csv`, [
                {
                  period_from: from,
                  period_to: to,
                  rooms: (rooms.data ?? []).length,
                  room_nights_sold: stats.soldNights,
                  occupancy_percent: stats.occupancy,
                  booked_value: stats.roomRevenue.toFixed(2),
                  payments_collected: stats.collected.toFixed(2),
                  adr: stats.adr.toFixed(2),
                  currency: stats.currency,
                },
              ])
            }
            className="rounded-full border border-border px-4 py-2 text-sm hover:bg-secondary"
          >
            Occupancy summary CSV
          </button>
        </div>
      </section>
    </div>
  );
}
