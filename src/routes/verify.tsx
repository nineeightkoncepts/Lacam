import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";

import { searchAvailability, createReservation, type AvailableRoom } from "@/lib/reservations.functions";

export const Route = createFileRoute("/verify")({
  head: () => ({
    meta: [
      { title: "Lacam Lodge — Reservation Engine Verification" },
      {
        name: "description",
        content:
          "Internal verification console for the Lacam Lodge reservation engine: live room availability search and real, database-enforced booking creation.",
      },
      { property: "og:title", content: "Lacam Lodge — Reservation Engine" },
      {
        property: "og:description",
        content:
          "Search genuine room availability and create real reservations backed by database-level double-booking protection.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: VerificationConsole,
});

function isoDate(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function VerificationConsole() {
  const router = useRouter();
  const search = useServerFn(searchAvailability);
  const book = useServerFn(createReservation);

  const [checkIn, setCheckIn] = useState(isoDate(1));
  const [checkOut, setCheckOut] = useState(isoDate(4));
  const [guests, setGuests] = useState(2);
  const [rooms, setRooms] = useState<AvailableRoom[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const selectedRooms = useMemo(
    () => (rooms ?? []).filter((r) => selected.includes(r.room_id)),
    [rooms, selected],
  );
  const total = selectedRooms.reduce((sum, r) => sum + Number(r.total_price), 0);
  const currency = selectedRooms[0]?.currency ?? "USD";

  async function onSearch(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    setSelected([]);
    try {
      const res = await search({ data: { checkIn, checkOut, guests } });
      setRooms(res.rooms);
      if (res.error) setMessage({ kind: "error", text: res.error });
    } finally {
      setBusy(false);
    }
  }

  async function onBook(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await book({
        data: {
          checkIn,
          checkOut,
          adults: guests,
          children: 0,
          roomIds: selected,
          idempotencyKey,
          guest: { firstName, lastName, email, phone },
        },
      });
      if (res.error || !res.booking) {
        setMessage({ kind: "error", text: res.error ?? "Booking failed." });
      } else {
        setMessage({
          kind: "success",
          text: `Reservation ${res.booking.booking_reference} created (${res.booking.status}) — ${res.booking.currency} ${Number(res.booking.total_amount).toFixed(2)}${res.booking.idempotent_replay ? " · duplicate submission safely ignored" : ""}`,
        });
        setIdempotencyKey(crypto.randomUUID());
        const refreshed = await search({ data: { checkIn, checkOut, guests } });
        setRooms(refreshed.rooms);
        setSelected([]);
        router.invalidate();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground">
      <div className="mx-auto w-full max-w-4xl space-y-8">
        <header className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Phase 1 · Backend foundation
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">
            Lacam Lodge reservation engine
          </h1>
          <p className="text-sm text-muted-foreground">
            Internal verification console. Availability and reservations come from the live
            database — overlaps are rejected by the database itself, not by this page.
          </p>
        </header>

        <section
          aria-labelledby="search-heading"
          className="rounded-xl border border-border bg-card p-5 shadow-sm"
        >
          <h2 id="search-heading" className="text-lg font-semibold">
            1. Search availability
          </h2>
          <form onSubmit={onSearch} className="mt-4 grid gap-4 sm:grid-cols-4">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Check-in</span>
              <input
                type="date"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
                className="rounded-md border border-input bg-background px-3 py-2"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Check-out</span>
              <input
                type="date"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
                className="rounded-md border border-input bg-background px-3 py-2"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Guests</span>
              <input
                type="number"
                min={1}
                max={20}
                value={guests}
                onChange={(e) => setGuests(Number(e.target.value))}
                className="rounded-md border border-input bg-background px-3 py-2"
                required
              />
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
              >
                {busy ? "Working…" : "Search"}
              </button>
            </div>
          </form>
        </section>

        {message && (
          <p
            role="status"
            className={`rounded-md border px-4 py-3 text-sm ${
              message.kind === "error"
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : "border-border bg-accent text-accent-foreground"
            }`}
          >
            {message.text}
          </p>
        )}

        {rooms && (
          <section aria-labelledby="rooms-heading" className="space-y-3">
            <h2 id="rooms-heading" className="text-lg font-semibold">
              2. Rooms for {checkIn} → {checkOut}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {rooms.map((room) => {
                const checked = selected.includes(room.room_id);
                return (
                  <li key={room.room_id}>
                    <label
                      className={`flex h-full cursor-pointer flex-col gap-1 rounded-xl border p-4 text-sm ${
                        room.is_available
                          ? checked
                            ? "border-primary bg-accent"
                            : "border-border bg-card"
                          : "border-border bg-muted opacity-70"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          Room {room.room_number} · {room.room_name}
                        </span>
                        <input
                          type="checkbox"
                          disabled={!room.is_available}
                          checked={checked}
                          onChange={(e) =>
                            setSelected((prev) =>
                              e.target.checked
                                ? [...prev, room.room_id]
                                : prev.filter((id) => id !== room.room_id),
                            )
                          }
                        />
                      </span>
                      <span className="text-muted-foreground">
                        {room.room_type} · sleeps {room.capacity}
                      </span>
                      <span className="text-muted-foreground">
                        {room.currency} {Number(room.price_per_night).toFixed(2)} / night ·{" "}
                        {room.nights} night(s) = {room.currency}{" "}
                        {Number(room.total_price).toFixed(2)}
                      </span>
                      <span className="mt-1 font-medium">
                        {room.is_available
                          ? "Available"
                          : `Unavailable — ${room.unavailable_reason}`}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {selected.length > 0 && (
          <section
            aria-labelledby="guest-heading"
            className="rounded-xl border border-border bg-card p-5 shadow-sm"
          >
            <h2 id="guest-heading" className="text-lg font-semibold">
              3. Guest details &amp; reservation
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {selectedRooms.length} room(s) · total {currency} {total.toFixed(2)} (taxes added by
              the server)
            </p>
            <form onSubmit={onBook} className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">First name</span>
                <input
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="rounded-md border border-input bg-background px-3 py-2"
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Last name</span>
                <input
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="rounded-md border border-input bg-background px-3 py-2"
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="rounded-md border border-input bg-background px-3 py-2"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Phone</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="rounded-md border border-input bg-background px-3 py-2"
                />
              </label>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-md bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
                >
                  {busy ? "Creating reservation…" : "Create reservation"}
                </button>
              </div>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}
