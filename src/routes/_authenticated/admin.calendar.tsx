import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { isoDate } from "@/lib/dates";
import {
  addDays,
  fetchBlocks,
  fetchBookings,
  fetchRooms,
  guestName,
  statusClass,
  STATUS_LABEL,
} from "@/lib/admin-data";

export const Route = createFileRoute("/_authenticated/admin/calendar")({
  component: CalendarView,
});

const DAYS = 21;

function CalendarView() {
  const [start, setStart] = useState(isoDate(0));
  const end = addDays(start, DAYS);

  const days = useMemo(
    () => Array.from({ length: DAYS }, (_, i) => addDays(start, i)),
    [start],
  );

  const rooms = useQuery({ queryKey: ["rooms"], queryFn: fetchRooms });
  const bookings = useQuery({
    queryKey: ["calendar-bookings", start, end],
    queryFn: () => fetchBookings({ from: start, to: end }),
  });
  const blocks = useQuery({
    queryKey: ["calendar-blocks", start, end],
    queryFn: () => fetchBlocks(start, end),
  });

  const activeBookings = (bookings.data ?? []).filter(
    (b) => !["cancelled", "no_show", "expired"].includes(b.status),
  );

  function cellFor(roomId: string, day: string) {
    const booking = activeBookings.find(
      (b) => b.booking_rooms.some((br) => br.room_id === roomId) && day >= b.check_in && day < b.check_out,
    );
    if (booking) return { kind: "booking" as const, booking };
    const block = (blocks.data ?? []).find(
      (bl) => bl.room_id === roomId && day >= bl.start_date && day < bl.end_date,
    );
    if (block) return { kind: "block" as const, block };
    return { kind: "free" as const };
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Availability calendar</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {DAYS} nights from {start}. Occupied nights are drawn from live reservations and blocks.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <button
            onClick={() => setStart(addDays(start, -DAYS))}
            className="rounded-full border border-border px-3 py-2 text-sm hover:bg-secondary"
          >
            ← Earlier
          </button>
          <label className="text-sm">
            <span className="text-muted-foreground">Start</span>
            <input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className="mt-1 block rounded-lg border border-input bg-background px-3 py-2"
            />
          </label>
          <button
            onClick={() => setStart(addDays(start, DAYS))}
            className="rounded-full border border-border px-3 py-2 text-sm hover:bg-secondary"
          >
            Later →
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-2"><span className="h-3 w-6 rounded bg-primary/70" /> Reserved</span>
        <span className="flex items-center gap-2"><span className="h-3 w-6 rounded bg-destructive/50" /> Blocked</span>
        <span className="flex items-center gap-2"><span className="h-3 w-6 rounded border border-border bg-background" /> Free</span>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full min-w-[900px] border-collapse text-xs">
          <thead>
            <tr className="border-b border-border">
              <th className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-medium">Room</th>
              {days.map((d) => (
                <th key={d} className="px-1 py-2 font-normal text-muted-foreground">
                  <div>{new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "narrow", timeZone: "UTC" })}</div>
                  <div className="font-medium text-foreground">{d.slice(8)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(rooms.data ?? []).map((room) => (
              <tr key={room.id} className="border-b border-border/60">
                <td className="sticky left-0 z-10 bg-card px-3 py-2 whitespace-nowrap">
                  <span className="font-medium">{room.room_number}</span>{" "}
                  <span className="text-muted-foreground">{room.room_types?.name}</span>
                </td>
                {days.map((d) => {
                  const cell = cellFor(room.id, d);
                  if (cell.kind === "booking") {
                    return (
                      <td key={d} className="p-0.5">
                        <div
                          title={`${guestName(cell.booking)} · ${cell.booking.booking_reference} · ${STATUS_LABEL[cell.booking.status]}`}
                          className={`h-7 rounded ${statusClass(cell.booking.status)} bg-primary/70 text-primary-foreground`}
                        />
                      </td>
                    );
                  }
                  if (cell.kind === "block") {
                    return (
                      <td key={d} className="p-0.5">
                        <div title={`Blocked · ${cell.block.reason}`} className="h-7 rounded bg-destructive/50" />
                      </td>
                    );
                  }
                  return (
                    <td key={d} className="p-0.5">
                      <div className="h-7 rounded border border-border bg-background" />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(rooms.isLoading || bookings.isLoading) && (
        <p className="text-sm text-muted-foreground">Loading calendar…</p>
      )}
    </div>
  );
}
