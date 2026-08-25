import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

export type RoomTypeSummary = {
  id: string;
  name: string;
  description: string | null;
  capacity: number;
  bed_configuration: string | null;
  amenities: string[];
  base_price: number;
  currency: string;
  image_url: string | null;
  rates: { occupancy: number; meal_plan: string; price: number }[];
};

export type LodgeInfo = {
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  currency: string;
  check_in_time: string;
  check_out_time: string;
  booking_policy: string | null;
  cancellation_policy: string | null;
};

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

export const getLodge = createServerFn({ method: "GET" }).handler(async () => {
  const supabase = publicClient();

  const [{ data: property }, { data: roomTypes }, { data: rates }] = await Promise.all([
    supabase
      .from("properties")
      .select(
        "name, address, phone, email, currency, check_in_time, check_out_time, booking_policy, cancellation_policy",
      )
      .eq("active", true)
      .limit(1)
      .maybeSingle(),
    supabase
      .from("room_types")
      .select(
        "id, name, description, capacity, bed_configuration, amenities, base_price, currency, image_url",
      )
      .eq("active", true)
      .order("base_price", { ascending: true }),
    supabase
      .from("room_type_rates")
      .select("room_type_id, occupancy, meal_plan, price")
      .order("occupancy", { ascending: true }),
  ]);

  return {
    property: (property ?? null) as LodgeInfo | null,
    roomTypes: (roomTypes ?? []).map((rt) => ({
      ...rt,
      rates: (rates ?? [])
        .filter((r) => r.room_type_id === rt.id)
        .map((r) => ({
          occupancy: r.occupancy,
          meal_plan: r.meal_plan as string,
          price: Number(r.price),
        })),
    })) as RoomTypeSummary[],
  };
});
