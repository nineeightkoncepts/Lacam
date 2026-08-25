import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const schema = z.object({
  reference: z.string().min(4).max(40),
  email: z.string().max(160).optional(),
  phone: z.string().max(40).optional(),
  pdfBase64: z.string().min(100).max(6_000_000),
});

export type BookingNotificationResult = {
  pdfUrl: string | null;
  whatsappNumber: string;
  guestEmailSent: boolean;
  reason: string | null;
};

/**
 * Called by the guest confirmation screen once the PDF is rendered in the browser.
 * The caller must prove they know the booking reference AND the email or phone on it.
 */
export const sendBookingNotifications = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => schema.parse(input))
  .handler(async ({ data }): Promise<BookingNotificationResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const {
      DEFAULT_NOTIFICATION_SETTINGS,
      businessAlertEmail,
      guestConfirmationEmail,
      normalizeSettings,
      sendMail,
    } = await import("./notifications.server");

    const { data: booking } = await supabaseAdmin
      .from("bookings")
      .select(
        "id, booking_reference, check_in, check_out, number_of_guests, total_amount, currency, special_requests, guests(first_name, last_name, email, phone), booking_rooms(number_of_nights, rooms(room_name, room_number))",
      )
      .eq("booking_reference", data.reference)
      .maybeSingle();

    if (!booking) return { pdfUrl: null, whatsappNumber: "", guestEmailSent: false, reason: "not_found" };

    const guest = booking.guests as unknown as {
      first_name: string;
      last_name: string;
      email: string | null;
      phone: string | null;
    };
    const email = (data.email ?? "").trim().toLowerCase();
    const phone = (data.phone ?? "").replace(/[^\d]/g, "");
    const emailOk = !!email && (guest.email ?? "").trim().toLowerCase() === email;
    const phoneOk = !!phone && (guest.phone ?? "").replace(/[^\d]/g, "") === phone;
    if (!emailOk && !phoneOk) {
      return { pdfUrl: null, whatsappNumber: "", guestEmailSent: false, reason: "not_authorized" };
    }

    const { data: settingsRow } = await supabaseAdmin
      .from("settings")
      .select("value")
      .eq("key", "notifications")
      .maybeSingle();
    const settings = settingsRow
      ? normalizeSettings(settingsRow.value)
      : DEFAULT_NOTIFICATION_SETTINGS;

    // Store the rendered PDF so the email and WhatsApp message can link to it.
    let pdfUrl: string | null = null;
    try {
      const bytes = Uint8Array.from(atob(data.pdfBase64), (c) => c.charCodeAt(0));
      const path = `${booking.booking_reference}.pdf`;
      await supabaseAdmin.storage
        .from("booking-confirmations")
        .upload(path, bytes, { contentType: "application/pdf", upsert: true });
      const { data: signed } = await supabaseAdmin.storage
        .from("booking-confirmations")
        .createSignedUrl(path, 60 * 60 * 24 * 365);
      pdfUrl = signed?.signedUrl ?? null;
    } catch (err) {
      console.error("confirmation pdf upload failed", err);
    }

    const rooms = (booking.booking_rooms ?? []).map((br) => {
      const room = br.rooms as unknown as { room_name: string | null; room_number: string };
      return room.room_name || `Room ${room.room_number}`;
    });
    const nights = booking.booking_rooms?.[0]?.number_of_nights ?? 1;
    const payload = {
      reference: booking.booking_reference,
      guestName: `${guest.first_name} ${guest.last_name}`.trim(),
      checkIn: booking.check_in,
      checkOut: booking.check_out,
      nights,
      guests: booking.number_of_guests,
      rooms,
      total: Number(booking.total_amount),
      currency: booking.currency,
      pdfUrl,
      specialRequests: booking.special_requests,
    };

    let guestEmailSent = false;
    let reason: string | null = null;
    if (settings.notifyGuest && guest.email) {
      const mail = guestConfirmationEmail(payload);
      const res = await sendMail(settings, {
        to: guest.email,
        ...mail,
        idempotencyKey: `guest-confirm-${booking.id}`,
      });
      guestEmailSent = res.sent;
      reason = res.reason ?? null;
    }

    if (settings.notifyBusiness) {
      const mail = businessAlertEmail({
        ...payload,
        email: guest.email ?? "",
        phone: guest.phone ?? "",
      });
      for (const to of settings.businessEmails) {
        await sendMail(settings, { to, ...mail, idempotencyKey: `staff-confirm-${booking.id}-${to}` });
      }
    }

    return { pdfUrl, whatsappNumber: settings.whatsappNumber, guestEmailSent, reason };
  });
