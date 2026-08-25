import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database } from "@/integrations/supabase/types";
import { errorCode, toFriendlyError } from "./reservation-errors";

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

const searchSchema = z.object({
  checkIn: dateString,
  checkOut: dateString,
  guests: z.number().int().min(1).max(20).default(1),
  mealPlan: z.enum(["bed_only", "bed_breakfast"]).default("bed_breakfast"),
});

const createSchema = z.object({
  checkIn: dateString,
  checkOut: dateString,
  adults: z.number().int().min(1).max(20),
  children: z.number().int().min(0).max(20).default(0),
  roomIds: z.array(z.string().uuid()).min(1).max(10),
  idempotencyKey: z.string().min(8).max(120),
  mealPlan: z.enum(["bed_only", "bed_breakfast"]).default("bed_breakfast"),
  specialRequests: z.string().max(2000).optional(),
  guest: z.object({
    firstName: z.string().min(1).max(80),
    lastName: z.string().min(1).max(80),
    email: z.string().email().max(160).optional().or(z.literal("")),
    phone: z.string().max(40).optional().or(z.literal("")),
    country: z.string().max(80).optional().or(z.literal("")),
  }),
});

/** Publishable-key client: RLS applies, reservation logic runs inside controlled database routines. */
function publicClient() {
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
  return createClient<Database>(process.env["SUPABASE_URL"]!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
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

export type AvailableRoom = {
  room_id: string;
  room_number: string;
  room_name: string | null;
  room_type_id: string;
  room_type: string;
  description: string | null;
  image_url: string | null;
  amenities: string[];
  bed_configuration: string | null;
  capacity: number;
  price_per_night: number;
  nights: number;
  total_price: number;
  currency: string;
  is_available: boolean;
  unavailable_reason: string | null;
};

export const searchAvailability = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => searchSchema.parse(input))
  .handler(async ({ data }) => {
    const supabase = publicClient();
    const { data: rows, error } = await supabase.rpc("search_availability", {
      p_check_in: data.checkIn,
      p_check_out: data.checkOut,
      p_guests: data.guests,
      p_meal_plan: data.mealPlan,
    });
    if (error) {
      console.error("search_availability failed", error);
      return { rooms: [] as AvailableRoom[], error: toFriendlyError(error.message) };
    }
    return { rooms: (rows ?? []) as unknown as AvailableRoom[], error: null as string | null };
  });

export const createReservation = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => createSchema.parse(input))
  .handler(async ({ data }) => {
    const supabase = publicClient();
    const { data: result, error } = await supabase.rpc("create_booking", {
      payload: {
        check_in: data.checkIn,
        check_out: data.checkOut,
        adults: data.adults,
        children: data.children,
        room_ids: data.roomIds,
        idempotency_key: data.idempotencyKey,
        meal_plan: data.mealPlan,
        special_requests: data.specialRequests ?? null,
        source: "website",
        guest: {
          first_name: data.guest.firstName,
          last_name: data.guest.lastName,
          email: data.guest.email || null,
          phone: data.guest.phone || null,
          country: data.guest.country || null,
        },
      },
    });

    if (error) {
      console.error("create_booking failed", error);
      return {
        booking: null,
        error: toFriendlyError(error.message),
        code: errorCode(error.message),
      };
    }
    return {
      booking: result as {
        booking_id: string;
        booking_reference: string;
        status: string;
        total_amount: number;
        currency: string;
        nights?: number;
        idempotent_replay?: boolean;
      },
      error: null as string | null,
      code: null as string | null,
    };
  });
