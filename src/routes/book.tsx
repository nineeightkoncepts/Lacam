import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import roomImage from "@/assets/lodge-room.jpg";
import { addDays, formatDate, isoDate, nightsBetween } from "@/lib/dates";
import { generateBookingPdf, type PdfRoom } from "@/lib/booking-pdf";

import { sendBookingNotifications } from "@/lib/notifications.functions";
import {
  createReservation,
  searchAvailability,
  type AvailableRoom,
} from "@/lib/reservations.functions";

const searchParams = z.object({
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  guests: z.coerce.number().int().min(1).max(20).optional(),
  mealPlan: z.enum(["bed_only", "bed_breakfast"]).optional(),
});

const MEAL_PLANS = [
  { value: "bed_breakfast", label: "Bed & Breakfast" },
  { value: "bed_only", label: "Bed only" },
] as const;
type MealPlan = (typeof MEAL_PLANS)[number]["value"];

export const Route = createFileRoute("/book")({
  validateSearch: searchParams,
  head: () => ({
    meta: [
      { title: "Book Your Stay — Lacam Lodge" },
      {
        name: "description",
        content:
          "Check live availability and confirm your Lacam Lodge reservation on one page: dates, rooms, guest details and instant confirmation.",
      },
      { property: "og:title", content: "Book Your Stay — Lacam Lodge" },
      {
        property: "og:description",
        content: "Live availability and instant reservation confirmation at Lacam Lodge.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: BookPage,
});

type Confirmation = {
  reference: string;
  status: string;
  total: number;
  currency: string;
  replay: boolean;
  nights: number;
  checkIn: string;
  checkOut: string;
  guests: number;
  mealPlan: MealPlan;
  rooms: PdfRoom[];
};

const inputClass =
  "h-12 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base text-foreground sm:h-10 sm:text-sm";

function BookPage() {
  const params = Route.useSearch();
  const navigate = useNavigate();
  const search = useServerFn(searchAvailability);
  const book = useServerFn(createReservation);
  const notify = useServerFn(sendBookingNotifications);

  const [checkIn, setCheckIn] = useState(params.checkIn ?? isoDate(1));
  const [checkOut, setCheckOut] = useState(params.checkOut ?? isoDate(3));
  const [guests, setGuests] = useState(params.guests ?? 2);
  const [mealPlan, setMealPlan] = useState<MealPlan>(params.mealPlan ?? "bed_breakfast");

  const [rooms, setRooms] = useState<AvailableRoom[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [notifyState, setNotifyState] = useState<"idle" | "sending" | "emailed" | "done">("idle");
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [lodgeWhatsapp, setLodgeWhatsapp] = useState("");
  const notifiedRef = useRef<string | null>(null);


  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState("");
  const [specialRequests, setSpecialRequests] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");

  useEffect(() => {
    setIdempotencyKey(crypto.randomUUID());
  }, []);

  const nights = nightsBetween(checkIn, checkOut);
  const stayKey = `${checkIn}|${checkOut}|${guests}|${mealPlan}`;
  const [searchedKey, setSearchedKey] = useState<string | null>(null);

  const selectedRooms = useMemo(
    () => (rooms ?? []).filter((r) => selected.includes(r.room_id)),
    [rooms, selected],
  );
  const subtotal = selectedRooms.reduce((sum, r) => sum + Number(r.total_price), 0);
  const currency = selectedRooms[0]?.currency ?? "USD";
  const capacity = selectedRooms.reduce((sum, r) => sum + r.capacity, 0);

  // Any change to the stay (nights, dates, guests, rate) invalidates availability.
  useEffect(() => {
    if (searchedKey && searchedKey !== stayKey && !confirmation) {
      setRooms(null);
      setSelected([]);
      setSearchedKey(null);
      setError("Your stay changed — please check availability for the new nights.");
    }
  }, [stayKey, searchedKey, confirmation]);

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    if (nights < 1) {
      setError("Please choose at least 1 night.");
      return;
    }
    setBusy(true);
    setError(null);
    setSelected([]);
    try {
      const res = await search({ data: { checkIn, checkOut, guests, mealPlan } });
      setRooms(res.rooms);
      setError(res.error);
      if (!res.error) {
        setSearchedKey(stayKey);
        navigate({ to: "/book", search: { checkIn, checkOut, guests, mealPlan }, replace: true });
      }
    } catch {
      setError("We couldn't load availability. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitBooking(e: React.FormEvent) {
    e.preventDefault();
    if (selected.length === 0) {
      setError("Pick at least one room first.");
      return;
    }
    if (capacity < guests) {
      setError("The selected rooms can't sleep that many guests — add another room.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await book({
        data: {
          checkIn,
          checkOut,
          adults: guests,
          children: 0,
          roomIds: selected,
          idempotencyKey,
          mealPlan,
          specialRequests: specialRequests || undefined,
          guest: { firstName, lastName, email, phone, country },
        },
      });
      if (res.error || !res.booking) {
        setError(res.error ?? "We couldn't complete your reservation.");
        if (res.code === "ROOM_UNAVAILABLE" || res.code === "ROOM_BLOCKED") {
          const refreshed = await search({ data: { checkIn, checkOut, guests, mealPlan } });
          setRooms(refreshed.rooms);
          setSelected([]);
        }
        return;
      }
      setConfirmation({
        reference: res.booking.booking_reference,
        status: res.booking.status,
        total: Number(res.booking.total_amount),
        currency: res.booking.currency,
        replay: Boolean(res.booking.idempotent_replay),
        nights,
        checkIn,
        checkOut,
        guests,
        mealPlan,
        rooms: selectedRooms.map((r) => ({
          name: r.room_name || r.room_type,
          roomNumber: r.room_number,
          bedConfiguration: r.bed_configuration,
          capacity: r.capacity,
          pricePerNight: Number(r.price_per_night),
          totalPrice: Number(r.total_price),
          currency: r.currency,
          imageUrl: r.image_url,
        })),
      });
      if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setError("We couldn't complete your reservation. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const available = (rooms ?? []).filter((r) => r.is_available);
  const unavailable = (rooms ?? []).filter((r) => !r.is_available);

  function pdfData(c: Confirmation) {
    return {
      reference: c.reference,
      status: c.status,
      guestName: `${firstName} ${lastName}`.trim(),
      email: email || undefined,
      phone: phone || undefined,
      checkIn: c.checkIn,
      checkOut: c.checkOut,
      nights: c.nights,
      guests: c.guests,
      mealPlan: MEAL_PLANS.find((m) => m.value === c.mealPlan)?.label ?? c.mealPlan,
      total: c.total,
      currency: c.currency,
      specialRequests: specialRequests || undefined,
      rooms: c.rooms,
    };
  }

  // Once a reservation exists, store its PDF and fire the email + WhatsApp handoff.
  useEffect(() => {
    if (!confirmation || notifiedRef.current === confirmation.reference) return;
    notifiedRef.current = confirmation.reference;
    setNotifyState("sending");
    (async () => {
      try {
        const pdf = await generateBookingPdf(pdfData(confirmation));
        const res = await notify({
          data: {
            reference: confirmation.reference,
            email: email || undefined,
            phone: phone || undefined,
            pdfBase64: pdf.base64,
          },
        });
        setPdfUrl(res.pdfUrl);
        setLodgeWhatsapp(res.whatsappNumber);
        setNotifyState(res.guestEmailSent ? "emailed" : "done");
      } catch {
        setNotifyState("done");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmation]);

  const whatsappHref = confirmation
    ? `https://wa.me/${lodgeWhatsapp.replace(/[^\d]/g, "")}?text=${encodeURIComponent(
        `Hello Lacam Lodge, this is ${firstName} ${lastName}. My booking reference is ${confirmation.reference} for ${confirmation.checkIn} to ${confirmation.checkOut} (${confirmation.nights} night${confirmation.nights === 1 ? "" : "s"}, ${confirmation.guests} guest${confirmation.guests === 1 ? "" : "s"}).${pdfUrl ? ` Confirmation PDF: ${pdfUrl}` : ""}`,
      )}`
    : "";


  if (confirmation) {
    return (
      <main className="mx-auto w-full max-w-3xl px-5 py-10">
        <section className="rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
          <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground">
            Reservation {confirmation.status}
          </p>
          <h1 className="mt-3 font-display text-3xl text-card-foreground">
            Thank you, {firstName}.
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Your booking reference is{" "}
            <span className="font-mono font-semibold text-foreground">
              {confirmation.reference}
            </span>
            . Keep it for check-in.
          </p>
          <p className="mt-4 text-sm text-foreground">
            {formatDate(confirmation.checkIn)} → {formatDate(confirmation.checkOut)} ·{" "}
            {confirmation.nights} night{confirmation.nights === 1 ? "" : "s"} · total{" "}
            {confirmation.currency} {confirmation.total.toFixed(2)} (incl. taxes)
          </p>
          {confirmation.replay && (
            <p className="mt-2 text-xs text-muted-foreground">
              We detected a duplicate submission and kept your original reservation.
            </p>
          )}
          {error && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {error}
            </p>
          )}
          <p className="mt-4 text-sm text-muted-foreground">
            {notifyState === "sending"
              ? "Preparing your confirmation…"
              : notifyState === "emailed"
                ? `A confirmation with your PDF has been emailed to ${email}.`
                : "Download your PDF confirmation below or send it to us on WhatsApp."}
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
            <button
              onClick={async () => {
                setPdfBusy(true);
                try {
                  const pdf = await generateBookingPdf(pdfData(confirmation));
                  pdf.download();
                } catch {
                  setError("We couldn't build the PDF. Please try again.");
                } finally {
                  setPdfBusy(false);
                }
              }}
              disabled={pdfBusy}
              className="w-full rounded-lg bg-primary px-5 py-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60 sm:w-auto sm:py-2.5"
            >
              {pdfBusy ? "Preparing PDF…" : "Download PDF confirmation"}
            </button>
            {lodgeWhatsapp && whatsappHref && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noreferrer"
                className="w-full rounded-lg border border-primary px-5 py-3 text-center text-sm font-medium text-primary transition-colors hover:bg-primary/10 sm:w-auto sm:py-2.5"
              >
                Send on WhatsApp
              </a>
            )}
            <button
              onClick={() => {
                setNotifyState("idle");
                notifiedRef.current = null;
                setPdfUrl(null);
                setConfirmation(null);
                setSelected([]);
                setRooms(null);
                setSearchedKey(null);
                setIdempotencyKey(crypto.randomUUID());
                setError(null);
              }}
              className="w-full rounded-lg border border-border px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary sm:w-auto sm:py-2.5"
            >
              Make another booking
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-32 pt-6 sm:px-5 sm:py-10 lg:pb-10">
      <header>
        <h1 className="font-display text-3xl text-foreground">Book your stay</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Pick your dates, choose rooms from live availability and confirm — all on this page.
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="mt-5 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}

      {/* 1 — stay */}
      <form
        onSubmit={runSearch}
        className="mt-6 grid grid-cols-2 gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:grid-cols-6 sm:gap-4 sm:p-5"
      >
        <label className="order-1 col-span-2 flex flex-col gap-1 text-sm sm:order-none sm:col-span-1">
          <span className="font-medium">Check-in</span>
          <input
            type="date"
            value={checkIn}
            min={isoDate(0)}
            onChange={(e) => {
              const value = e.target.value;
              const keep = Math.max(1, nightsBetween(checkIn, checkOut) || 1);
              setCheckIn(value);
              setCheckOut(addDays(value, keep));
            }}
            className={inputClass}
            required
          />
        </label>
        <label className="order-3 flex flex-col gap-1 text-sm sm:order-none">
          <span className="font-medium">Nights</span>
          <input
            type="number"
            min={1}
            max={60}
            value={nights || 1}
            onChange={(e) => {
              const n = Math.min(60, Math.max(1, Number(e.target.value) || 1));
              setCheckOut(addDays(checkIn, n));
            }}
            className={inputClass}
            required
          />
        </label>
        <label className="order-2 col-span-2 flex flex-col gap-1 text-sm sm:order-none sm:col-span-1">
          <span className="font-medium">Check-out</span>
          <input
            type="date"
            value={checkOut}
            min={addDays(checkIn, 1)}
            onChange={(e) => setCheckOut(e.target.value)}
            className={inputClass}
            required
          />
        </label>
        <label className="order-4 flex flex-col gap-1 text-sm sm:order-none">
          <span className="font-medium">Guests</span>
          <input
            type="number"
            min={1}
            max={20}
            value={guests}
            onChange={(e) => setGuests(Number(e.target.value))}
            className={inputClass}
            required
          />
        </label>
        <label className="order-5 col-span-2 flex flex-col gap-1 text-sm sm:order-none sm:col-span-1">
          <span className="font-medium">Rate</span>
          <select
            value={mealPlan}
            onChange={(e) => setMealPlan(e.target.value as MealPlan)}
            className={inputClass}
          >
            {MEAL_PLANS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <div className="order-6 col-span-2 flex items-end sm:order-none sm:col-span-1">
          <button
            type="submit"
            disabled={busy}
            className="min-h-12 w-full rounded-lg bg-primary px-5 py-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60 sm:min-h-0 sm:py-2.5"
          >
            {busy ? "Checking…" : "Check availability"}
          </button>
        </div>
        <p className="order-7 col-span-2 text-sm text-muted-foreground sm:order-none sm:col-span-6">
          {nights > 0
            ? `${nights} night${nights === 1 ? "" : "s"} · ${formatDate(checkIn)} → ${formatDate(checkOut)}`
            : "Choose at least one night."}
        </p>
      </form>

      {/* 2 — rooms */}
      {rooms && (
        <section className="mt-8">
          <h2 className="font-display text-2xl text-foreground">
            {available.length} room{available.length === 1 ? "" : "s"} available
          </h2>

          {available.length === 0 && (
            <p className="mt-3 rounded-lg border border-border bg-secondary/50 px-4 py-3 text-sm text-muted-foreground">
              Nothing is free for those dates. Try shifting your stay by a night or two.
            </p>
          )}

          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {available.map((room) => {
              const checked = selected.includes(room.room_id);
              return (
                <li key={room.room_id}>
                  <label
                    className={`flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl border bg-card transition-colors ${
                      checked ? "border-primary ring-1 ring-primary" : "border-border"
                    }`}
                  >
                    <img
                      src={room.image_url || roomImage}
                      alt={`${room.room_type} room at Lacam Lodge`}
                      loading="lazy"
                      width={1280}
                      height={960}
                      className="h-36 w-full object-cover"
                    />
                    <div className="flex flex-1 flex-col gap-1 p-4 text-sm">
                      <span className="flex items-start justify-between gap-2">
                        <span className="font-display text-lg text-card-foreground">
                          {room.room_name || `Room ${room.room_number}`}
                        </span>
                        <input
                          type="checkbox"
                          className="mt-1.5 size-4 accent-[var(--primary)]"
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
                        {room.bed_configuration ? ` · ${room.bed_configuration}` : ""}
                      </span>
                      <span className="mt-auto pt-2 font-medium text-foreground">
                        {room.currency} {Number(room.price_per_night).toFixed(0)} / night ·{" "}
                        {room.nights} night{room.nights === 1 ? "" : "s"} = {room.currency}{" "}
                        {Number(room.total_price).toFixed(2)}
                      </span>
                    </div>
                  </label>
                </li>
              );
            })}
          </ul>

          {unavailable.length > 0 && (
            <p className="mt-3 text-sm text-muted-foreground">
              {unavailable.length} other room{unavailable.length === 1 ? " is" : "s are"} already
              taken for these dates.
            </p>
          )}
        </section>
      )}

      {/* 3 — guest details + summary */}
      {rooms && available.length > 0 && (
        <section className="mt-8 grid gap-6 lg:grid-cols-[1fr_300px]">
          <form
            id="guest-details-form"
            onSubmit={submitBooking}
            className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"
          >
            <h2 className="font-display text-2xl text-card-foreground">Your details</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">First name</span>
                <input
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className={inputClass}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Last name</span>
                <input
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className={inputClass}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Phone</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Country</span>
                <input
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className={inputClass}
                />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Special requests</span>
              <textarea
                value={specialRequests}
                onChange={(e) => setSpecialRequests(e.target.value)}
                rows={3}
                maxLength={2000}
                className="w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base text-foreground sm:text-sm"
                placeholder="Airport pickup, dietary needs, late arrival…"
              />
            </label>
            <button
              type="submit"
              disabled={busy || !idempotencyKey || selected.length === 0}
              className="hidden w-full rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60 sm:w-auto lg:block lg:py-2.5"
            >
              {busy ? "Confirming…" : "Confirm reservation"}
            </button>
          </form>

          <aside className="order-first h-fit rounded-2xl border border-border bg-secondary/40 p-5 text-sm sm:p-6 lg:order-none lg:sticky lg:top-6">
            <h3 className="font-display text-lg text-foreground">Your stay</h3>
            <p className="mt-2 text-muted-foreground">
              {formatDate(checkIn)} → {formatDate(checkOut)}
              <br />
              {nights} night{nights === 1 ? "" : "s"} · {guests} guest{guests === 1 ? "" : "s"}
            </p>
            <ul className="mt-4 space-y-2">
              {selectedRooms.length === 0 && (
                <li className="text-muted-foreground">No rooms selected yet.</li>
              )}
              {selectedRooms.map((r) => (
                <li key={r.room_id} className="flex justify-between gap-3">
                  <span>{r.room_name || `Room ${r.room_number}`}</span>
                  <span>
                    {r.currency} {Number(r.total_price).toFixed(2)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 flex justify-between border-t border-border pt-3 font-medium text-foreground">
              <span>Total</span>
              <span>
                {currency} {subtotal.toFixed(2)}
              </span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Rates include the Sipi Town Council tax.
            </p>
          </aside>
        </section>
      )}

      {rooms && available.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 px-4 py-3 shadow-[0_-4px_20px_hsl(0_0%_0%/0.08)] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-5xl items-center gap-3">
            <div className="min-w-0">
              <p className="truncate text-xs text-muted-foreground">
                {selected.length} room{selected.length === 1 ? "" : "s"} · {nights} night
                {nights === 1 ? "" : "s"}
              </p>
              <p className="truncate text-base font-semibold text-foreground">
                {currency} {subtotal.toFixed(2)}
              </p>
            </div>
            <button
              type="submit"
              form="guest-details-form"
              disabled={busy || !idempotencyKey || selected.length === 0}
              className="ml-auto min-h-12 shrink-0 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
            >
              {busy ? "Confirming…" : "Confirm reservation"}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
