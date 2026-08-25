import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { isoDate, formatDate } from "@/lib/dates";
import {
  fetchBookings,
  fetchDashboard,
  guestName,
  roomLabels,
  STATUS_LABEL,
  statusClass,
} from "@/lib/admin-data";

export const Route = createFileRoute("/_authenticated/admin/")({
  component: Dashboard,
});

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-3xl tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Dashboard() {
  const [date, setDate] = useState(isoDate(0));
  const summary = useQuery({ queryKey: ["dashboard", date], queryFn: () => fetchDashboard(date) });
  const arrivals = useQuery({
    queryKey: ["arrivals", date],
    queryFn: () => fetchBookings({ from: date, to: date }),
  });

  const s = summary.data ?? {};
  const num = (k: string) => Number(s[k] ?? 0);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Today at the lodge</h1>
          <p className="mt-1 text-sm text-muted-foreground">{formatDate(date)}</p>
        </div>
        <label className="text-sm">
          <span className="mr-2 text-muted-foreground">Business date</span>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-input bg-background px-3 py-2"
          />
        </label>
      </div>

      {summary.isError && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Could not load today’s figures.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label="Occupancy"
          value={`${num("occupancy_rate")}%`}
          hint={`${num("occupied_rooms")} of ${num("total_rooms")} rooms occupied`}
        />
        <Metric label="Arrivals" value={String(num("arrivals"))} hint={`${num("departures")} departures`} />
        <Metric label="In house" value={String(num("in_house"))} hint={`${num("pending")} pending requests`} />
        <Metric
          label="Revenue this month"
          value={num("revenue_month").toLocaleString(undefined, { maximumFractionDigits: 0 })}
          hint={`Outstanding ${num("outstanding").toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
        />
      </div>

      <section className="rounded-2xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="font-display text-xl">Movements on {formatDate(date)}</h2>
          <Link to="/admin/reservations" className="text-sm text-primary underline-offset-4 hover:underline">
            All reservations
          </Link>
        </div>
        {arrivals.isLoading ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">Loading…</p>
        ) : (arrivals.data ?? []).length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">No stays touching this date.</p>
        ) : (
          <ul className="divide-y divide-border">
            {(arrivals.data ?? []).map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
                <div>
                  <p className="font-medium">
                    {guestName(b)} · <span className="text-muted-foreground">{b.booking_reference}</span>
                  </p>
                  <p className="text-muted-foreground">
                    Rooms {roomLabels(b)} · {b.check_in} → {b.check_out}
                  </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-medium ${statusClass(b.status)}`}>
                  {STATUS_LABEL[b.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
