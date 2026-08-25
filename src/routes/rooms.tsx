import { createFileRoute, Link } from "@tanstack/react-router";

import roomImage from "@/assets/lodge-room.jpg";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { getLodge } from "@/lib/lodge.functions";

export const Route = createFileRoute("/rooms")({
  loader: () => getLodge(),
  head: () => ({
    meta: [
      { title: "Rooms & Rates — Lacam Lodge" },
      {
        name: "description",
        content:
          "Explore Lacam Lodge room types: bed configurations, capacity, amenities and nightly rates, with live availability and instant booking.",
      },
      { property: "og:title", content: "Rooms & Rates — Lacam Lodge" },
      {
        property: "og:description",
        content: "Room types, amenities and nightly rates at Lacam Lodge.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: RoomsPage,
});

function RoomsPage() {
  const { roomTypes } = Route.useLoaderData();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <main className="flex-1">
        <div className="mx-auto w-full max-w-6xl px-5 py-16">
          <h1 className="font-display text-4xl text-foreground">Rooms &amp; rates</h1>
          <p className="mt-3 max-w-xl text-sm text-muted-foreground">
            Rates are per room per night and include the local hotel tax payable to Sipi Town
            Council. Children 0–4 stay free (accommodation only); 5–11 pay half the adult sharing
            rate, except in the Hippos rooms.
          </p>

          <ul className="mt-12 space-y-10">
            {roomTypes.map((rt) => (
              <li
                key={rt.id}
                className="grid gap-6 overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:grid-cols-[minmax(0,320px)_1fr]"
              >
                <img
                  src={rt.image_url || roomImage}
                  alt={`${rt.name} room at Lacam Lodge`}
                  loading="lazy"
                  width={1280}
                  height={960}
                  className="h-56 w-full object-cover md:h-full"
                />
                <div className="space-y-3 p-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <h2 className="font-display text-2xl text-card-foreground">{rt.name}</h2>
                    <p className="text-sm font-medium text-foreground">
                      from {rt.currency}{" "}
                      {Math.min(...(rt.rates.length ? rt.rates.map((r) => r.price) : [Number(rt.base_price)])).toFixed(0)}{" "}
                      <span className="text-muted-foreground">/ night</span>
                    </p>
                  </div>
                  <p className="text-sm text-muted-foreground">{rt.description}</p>
                  <p className="text-sm text-muted-foreground">
                    Sleeps {rt.capacity}
                    {rt.bed_configuration ? ` · ${rt.bed_configuration}` : ""}
                  </p>
                  {rt.rates.length > 0 && (
                    <table className="mt-2 w-full max-w-sm text-sm">
                      <thead>
                        <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                          <th className="py-1 font-medium">Guests</th>
                          <th className="py-1 font-medium">Bed only</th>
                          <th className="py-1 font-medium">B&amp;B</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...new Set(rt.rates.map((r) => r.occupancy))]
                          .sort((a, b) => a - b)
                          .map((occ) => {
                            const only = rt.rates.find(
                              (r) => r.occupancy === occ && r.meal_plan === "bed_only",
                            );
                            const bb = rt.rates.find(
                              (r) => r.occupancy === occ && r.meal_plan === "bed_breakfast",
                            );
                            return (
                              <tr key={occ} className="border-t border-border/60">
                                <td className="py-1">{occ}</td>
                                <td className="py-1">{only ? `${rt.currency} ${only.price.toFixed(0)}` : "—"}</td>
                                <td className="py-1">{bb ? `${rt.currency} ${bb.price.toFixed(0)}` : "—"}</td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  )}
                  {rt.amenities.length > 0 && (
                    <ul className="flex flex-wrap gap-2 pt-1">
                      {rt.amenities.map((a) => (
                        <li
                          key={a}
                          className="rounded-full bg-secondary px-3 py-1 text-xs text-secondary-foreground"
                        >
                          {a}
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="pt-2">
                    <Link
                      to="/book"
                      className="inline-flex rounded-lg bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                    >
                      Check dates
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
