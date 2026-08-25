import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type BookingStatus = Database["public"]["Enums"]["booking_status"];

export type Access = {
  authenticated: boolean;
  user_id?: string;
  roles?: string[];
  is_staff?: boolean;
  can_manage?: boolean;
  is_admin?: boolean;
  staff_exists?: boolean;
};

export type AdminBooking = {
  id: string;
  booking_reference: string;
  check_in: string;
  check_out: string;
  status: BookingStatus;
  payment_status: string;
  source: string;
  number_of_guests: number;
  total_amount: number;
  currency: string;
  special_requests: string | null;
  created_at: string;
  guests: { first_name: string; last_name: string; email: string | null; phone: string | null } | null;
  booking_rooms: { id: string; room_id: string; subtotal: number; rooms: { room_number: string; room_name: string | null } | null }[];
};

const BOOKING_SELECT =
  "id, booking_reference, check_in, check_out, status, payment_status, source, number_of_guests, total_amount, currency, special_requests, created_at, guests(first_name,last_name,email,phone), booking_rooms(id, room_id, subtotal, rooms(room_number, room_name))";

export async function fetchAccess(): Promise<Access> {
  const { data, error } = await supabase.rpc("my_access");
  if (error) throw error;
  return (data ?? { authenticated: false }) as Access;
}

export async function fetchDashboard(date: string) {
  const { data, error } = await supabase.rpc("dashboard_summary", { p_date: date });
  if (error) throw error;
  return data as Record<string, number | string>;
}

export async function fetchBookings(opts: { from?: string; to?: string; status?: BookingStatus | "all" }) {
  let q = supabase.from("bookings").select(BOOKING_SELECT).order("check_in", { ascending: true });
  if (opts.from) q = q.gte("check_out", opts.from);
  if (opts.to) q = q.lte("check_in", opts.to);
  if (opts.status && opts.status !== "all") q = q.eq("status", opts.status);
  const { data, error } = await q.limit(500);
  if (error) throw error;
  return (data ?? []) as unknown as AdminBooking[];
}

export async function fetchRooms() {
  const { data, error } = await supabase
    .from("rooms")
    .select("id, room_number, room_name, status, room_types(name)")
    .eq("active", true)
    .order("room_number");
  if (error) throw error;
  return (data ?? []) as unknown as {
    id: string;
    room_number: string;
    room_name: string | null;
    status: string;
    room_types: { name: string } | null;
  }[];
}

export async function fetchBlocks(from: string, to: string) {
  const { data, error } = await supabase
    .from("room_blocks")
    .select("id, room_id, start_date, end_date, reason, status")
    .eq("status", "active")
    .lte("start_date", to)
    .gte("end_date", from);
  if (error) throw error;
  return data ?? [];
}

export async function fetchPayments(from: string, to: string) {
  const { data, error } = await supabase
    .from("payments")
    .select("id, amount, currency, status, payment_method, paid_at, created_at, booking_id, bookings(booking_reference)")
    .gte("created_at", `${from}T00:00:00Z`)
    .lte("created_at", `${to}T23:59:59Z`)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as {
    id: string;
    amount: number;
    currency: string;
    status: string;
    payment_method: string | null;
    paid_at: string | null;
    created_at: string;
    booking_id: string;
    bookings: { booking_reference: string } | null;
  }[];
}

export function guestName(b: AdminBooking) {
  return b.guests ? `${b.guests.first_name} ${b.guests.last_name}` : "Unknown guest";
}

export function roomLabels(b: AdminBooking) {
  return b.booking_rooms.map((br) => br.rooms?.room_number ?? "?").join(", ");
}

export function toCsv(rows: Record<string, unknown>[]) {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]!);
  const escape = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))].join("\n");
}

export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const STATUS_LABEL: Record<BookingStatus, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  checked_in: "Checked in",
  checked_out: "Checked out",
  cancelled: "Cancelled",
  no_show: "No show",
  expired: "Expired",
};

export function statusClass(status: BookingStatus) {
  switch (status) {
    case "confirmed":
      return "bg-primary/15 text-primary";
    case "checked_in":
      return "bg-accent text-accent-foreground";
    case "pending":
      return "bg-secondary text-secondary-foreground";
    case "cancelled":
    case "no_show":
    case "expired":
      return "bg-destructive/10 text-destructive";
    default:
      return "bg-muted text-muted-foreground";
  }
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
