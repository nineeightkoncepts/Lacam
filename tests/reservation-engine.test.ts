/**
 * Reservation engine integration tests — run against the live Lovable Cloud database.
 * Covers availability rules, booking validation, idempotency and true concurrency.
 */
import { describe, expect, it, beforeAll } from "vitest";
import { createClient } from "@supabase/supabase-js";

const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"]!;
const key =
  process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"]!;

function client() {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input: any, init: any) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) {
          h.delete("Authorization");
        }
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

const supabase = client();

/** Privileged client used ONLY by tests to clean up and to set up room blocks. */
const admin = createClient(url, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function day(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

// Far-future window so tests never collide with demo data.
const base = 400;
const A_IN = day(base);
const A_OUT = day(base + 3);

let roomId: string;
let blockedRoomId: string;

async function search(checkIn: string, checkOut: string, guests = 1) {
  const { data, error } = await supabase.rpc("search_availability", {
    p_check_in: checkIn,
    p_check_out: checkOut,
    p_guests: guests,
  });
  if (error) throw error;
  return data as any[];
}

function bookingPayload(overrides: Record<string, unknown> = {}) {
  return {
    check_in: A_IN,
    check_out: A_OUT,
    adults: 1,
    children: 0,
    room_ids: [roomId],
    idempotency_key: crypto.randomUUID(),
    guest: { first_name: "Test", last_name: "Guest", email: `test+${crypto.randomUUID()}@example.com` },
    ...overrides,
  };
}

async function book(payload: Record<string, unknown>) {
  return supabase.rpc("create_booking", { payload });
}

beforeAll(async () => {
  const rooms = await search(A_IN, A_OUT, 1);
  expect(rooms.length).toBeGreaterThan(0);
  const free = rooms.filter((r) => r.is_available);
  roomId = free[0].room_id;
  blockedRoomId = free[1].room_id;
});

describe("availability engine", () => {
  it("lists rooms with prices and nights", async () => {
    const rooms = await search(A_IN, A_OUT);
    expect(rooms[0].nights).toBe(3);
    expect(Number(rooms[0].price_per_night)).toBeGreaterThan(0);
    expect(Number(rooms[0].total_price)).toBeCloseTo(Number(rooms[0].price_per_night) * 3, 2);
  });

  it("hides a room once booked, and re-shows it after cancellation", async () => {
    const { data, error } = await book(bookingPayload());
    expect(error).toBeNull();
    const bookingId = (data as any).booking_id;

    const after = await search(A_IN, A_OUT);
    expect(after.find((r) => r.room_id === roomId)!.is_available).toBe(false);

    // partial overlap is also unavailable
    const overlap = await search(day(base + 2), day(base + 5));
    expect(overlap.find((r) => r.room_id === roomId)!.is_available).toBe(false);

    // adjacent stay (same-day checkout/check-in) stays available
    const adjacent = await search(A_OUT, day(base + 6));
    expect(adjacent.find((r) => r.room_id === roomId)!.is_available).toBe(true);

    await cancel(bookingId);
    const released = await search(A_IN, A_OUT);
    expect(released.find((r) => r.room_id === roomId)!.is_available).toBe(true);
  });

  it("filters rooms that cannot hold the party size", async () => {
    const rooms = await search(A_IN, A_OUT, 20);
    expect(rooms.every((r) => !r.is_available)).toBe(true);
    expect(rooms.every((r) => r.unavailable_reason === "capacity" || !r.is_available)).toBe(true);
  });
});

describe("booking validation", () => {
  it("rejects past dates", async () => {
    const { error } = await book(bookingPayload({ check_in: day(-3), check_out: day(-1) }));
    expect(error?.message).toContain("PAST_DATES");
  });

  it("rejects check-out on or before check-in", async () => {
    const { error } = await book(bookingPayload({ check_out: A_IN }));
    expect(error?.message).toContain("INVALID_DATES");
  });

  it("rejects zero guests", async () => {
    const { error } = await book(bookingPayload({ adults: 0 }));
    expect(error?.message).toContain("INVALID_GUESTS");
  });

  it("rejects a party larger than room capacity", async () => {
    const { error } = await book(bookingPayload({ adults: 12 }));
    expect(error?.message).toContain("CAPACITY_EXCEEDED");
  });

  it("treats a repeated submission as the same reservation", async () => {
    const payload = bookingPayload({ check_in: day(base + 20), check_out: day(base + 22) });
    const first = await book(payload);
    const second = await book(payload);
    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    expect((second.data as any).booking_id).toBe((first.data as any).booking_id);
    expect((second.data as any).idempotent_replay).toBe(true);
    await cancel((first.data as any).booking_id);
  });
});

describe("double-booking protection", () => {
  it("refuses an identical second reservation", async () => {
    const inD = day(base + 40);
    const outD = day(base + 43);
    const first = await book(bookingPayload({ check_in: inD, check_out: outD }));
    expect(first.error).toBeNull();
    const second = await book(bookingPayload({ check_in: inD, check_out: outD }));
    expect(second.error?.message).toContain("ROOM_UNAVAILABLE");
    await cancel((first.data as any).booking_id);
  });

  it("refuses a partially overlapping reservation", async () => {
    const first = await book(bookingPayload({ check_in: day(base + 60), check_out: day(base + 63) }));
    expect(first.error).toBeNull();
    const second = await book(bookingPayload({ check_in: day(base + 62), check_out: day(base + 65) }));
    expect(second.error?.message).toContain("ROOM_UNAVAILABLE");
    await cancel((first.data as any).booking_id);
  });

  it("allows a back-to-back reservation starting on the checkout day", async () => {
    const first = await book(bookingPayload({ check_in: day(base + 80), check_out: day(base + 83) }));
    const second = await book(bookingPayload({ check_in: day(base + 83), check_out: day(base + 85) }));
    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    await cancel((first.data as any).booking_id);
    await cancel((second.data as any).booking_id);
  });

  it("CRITICAL: two simultaneous requests for the same room — exactly one succeeds", async () => {
    const inD = day(base + 100);
    const outD = day(base + 103);
    const results = await Promise.all([
      client().rpc("create_booking", {
        payload: { ...bookingPayload({ check_in: inD, check_out: outD }), guest: { first_name: "User", last_name: "A" } },
      }),
      client().rpc("create_booking", {
        payload: { ...bookingPayload({ check_in: inD, check_out: outD }), guest: { first_name: "User", last_name: "B" } },
      }),
    ]);
    const ok = results.filter((r) => !r.error);
    const failed = results.filter((r) => r.error);
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0]!.error!.message).toMatch(/ROOM_UNAVAILABLE|could not serialize|deadlock/i);
    await cancel((ok[0]!.data as any).booking_id);
  });

  it("CRITICAL: simultaneous overlapping (not identical) requests — exactly one succeeds", async () => {
    const results = await Promise.all([
      client().rpc("create_booking", {
        payload: bookingPayload({ check_in: day(base + 120), check_out: day(base + 123) }),
      }),
      client().rpc("create_booking", {
        payload: bookingPayload({ check_in: day(base + 122), check_out: day(base + 125) }),
      }),
    ]);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    await cancel((results.find((r) => !r.error)!.data as any).booking_id);
  });
});

describe("security", () => {
  it("does not expose bookings or guests to anonymous callers", async () => {
    const bookings = await supabase.from("bookings").select("id").limit(1);
    const guests = await supabase.from("guests").select("id").limit(1);
    expect(bookings.data ?? []).toHaveLength(0);
    expect(guests.data ?? []).toHaveLength(0);
  });

  it("does not allow anonymous callers to run staff routines", async () => {
    const { error } = await supabase.rpc("dashboard_summary", {});
    expect(error).not.toBeNull();
  });

  it("exposes only active rooms publicly", async () => {
    const { data, error } = await supabase.from("rooms").select("id, active");
    expect(error).toBeNull();
    expect((data ?? []).every((r: any) => r.active)).toBe(true);
  });
});

/** Test cleanup: cancel a booking so its rooms return to inventory. */
async function cancel(bookingId: string) {
  const { error } = await admin
    .from("bookings")
    .update({ status: "cancelled", cancelled_at: new Date().toISOString(), cancellation_reason: "automated test" })
    .eq("id", bookingId);
  if (error) throw error;
}

describe("room blocks", () => {
  it("removes a blocked room from availability", async () => {
    const start = day(base + 200);
    const end = day(base + 205);
    const { data: block, error } = await admin
      .from("room_blocks")
      .insert({ room_id: blockedRoomId, start_date: start, end_date: end, reason: "maintenance", notes: "automated test" })
      .select("id")
      .single();
    expect(error).toBeNull();
    const rooms = await search(day(base + 201), day(base + 203));
    const room = rooms.find((r) => r.room_id === blockedRoomId)!;
    expect(room.is_available).toBe(false);
    expect(room.unavailable_reason).toBe("blocked");

    const attempt = await book(
      bookingPayload({ room_ids: [blockedRoomId], check_in: day(base + 201), check_out: day(base + 203) }),
    );
    expect(attempt.error?.message).toContain("ROOM_BLOCKED");
    await admin.from("room_blocks").update({ status: "released" }).eq("id", block!.id);
  });
});
