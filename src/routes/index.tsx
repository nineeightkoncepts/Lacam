import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import heroImage from "@/assets/lodge-hero.jpg";
import roomImage from "@/assets/lodge-room.jpg";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { getLodge } from "@/lib/lodge.functions";
import { isoDate } from "@/lib/dates";

export const Route = createFileRoute("/")({
  loader: () => getLodge(),
  head: () => ({
    meta: [
      { title: "Lacam Lodge — Book Cottages Above Sipi Falls" },
      {
        name: "description",
        content:
          "Book a room at Lacam Lodge: thatched cottages above the valley, real-time availability and instant confirmation. Rates from USD per night.",
      },
      { property: "og:title", content: "Lacam Lodge — Book Cottages Above Sipi Falls" },
      {
        property: "og:description",
        content:
          "Thatched cottages, valley views and instant online reservations at Lacam Lodge.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
});

function HomePage() {
  const { property, roomTypes } = Route.useLoaderData();
  const navigate = useNavigate();
  const [checkIn, setCheckIn] = useState(isoDate(1));
  const [checkOut, setCheckOut] = useState(isoDate(3));
  const [guests, setGuests] = useState(2);

  const currency = property?.currency ?? "USD";
  const from = roomTypes.length
    ? Math.min(...roomTypes.map((rt) => Number(rt.base_price)))
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <main className="flex-1">
        <section className="relative isolate overflow-hidden">
          <img
            src={heroImage}
            alt="Lacam Lodge cottages lit by lanterns at dusk above a misty valley"
            width={1920}
            height={1088}
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-foreground/80 via-foreground/55 to-foreground/85" />
          <div className="relative mx-auto w-full max-w-6xl px-5 py-24 sm:py-32">
            <p className="text-xs uppercase tracking-[0.35em] text-background/70">
              {property?.address ?? "Lacam Lodge"}
            </p>
            <h1 className="mt-4 max-w-2xl font-display text-4xl leading-tight text-background sm:text-6xl">
              A quiet lodge above the valley
            </h1>
            <p className="mt-5 max-w-xl text-base text-background/85">
              Stone-and-thatch cottages, lantern-lit verandas and sunrise over the hills.
              Live availability, honest rates{from ? `, from ${currency} ${from.toFixed(0)} a night` : ""}.
            </p>

            <form
              className="mt-10 grid max-w-3xl gap-3 rounded-2xl border border-background/20 bg-background/95 p-4 shadow-xl sm:grid-cols-[1fr_1fr_auto_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                navigate({ to: "/book", search: { checkIn, checkOut, guests } });
              }}
            >
              <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Check-in
                <input
                  type="date"
                  value={checkIn}
                  min={isoDate(0)}
                  onChange={(e) => setCheckIn(e.target.value)}
                  className="rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Check-out
                <input
                  type="date"
                  value={checkOut}
                  min={checkIn}
                  onChange={(e) => setCheckOut(e.target.value)}
                  className="rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Guests
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={guests}
                  onChange={(e) => setGuests(Number(e.target.value))}
                  className="w-24 rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                  required
                />
              </label>
              <button
                type="submit"
                className="self-end rounded-lg bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                Check availability
              </button>
            </form>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-5 py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl text-foreground">Where you'll sleep</h2>
              <p className="mt-2 max-w-lg text-sm text-muted-foreground">
                Four room styles, each with a private veranda and views across the escarpment.
              </p>
            </div>
            <Link
              to="/rooms"
              className="rounded-full border border-border px-5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
            >
              All rooms
            </Link>
          </div>

          <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {roomTypes.slice(0, 3).map((rt) => (
              <li
                key={rt.id}
                className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
              >
                <img
                  src={rt.image_url || roomImage}
                  alt={`${rt.name} at Lacam Lodge`}
                  loading="lazy"
                  width={1280}
                  height={960}
                  className="h-48 w-full object-cover"
                />
                <div className="space-y-2 p-5">
                  <h3 className="font-display text-xl text-card-foreground">{rt.name}</h3>
                  <p className="line-clamp-3 text-sm text-muted-foreground">{rt.description}</p>
                  <p className="pt-1 text-sm font-medium text-foreground">
                    {rt.currency} {Number(rt.base_price).toFixed(0)} / night · sleeps {rt.capacity}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="border-y border-border/60 bg-secondary/40">
          <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-16 sm:grid-cols-3">
            {[
              {
                title: "Instant confirmation",
                body: "Your room is held the moment you book — availability is checked against the live register.",
              },
              {
                title: `Check-in ${property?.check_in_time?.slice(0, 5) ?? "14:00"}`,
                body: `Check-out ${property?.check_out_time?.slice(0, 5) ?? "10:00"}. Late arrivals welcome with notice.`,
              },
              {
                title: "Talk to us",
                body: property?.phone ?? property?.email ?? "Reach the front desk any time.",
              },
            ].map((item) => (
              <div key={item.title}>
                <h3 className="font-display text-lg text-foreground">{item.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{item.body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
