import { EmailAPIError, sendLovableEmail } from "@lovable.dev/email-js";

export type NotificationSettings = {
  businessEmails: string[];
  notifyBusiness: boolean;
  notifyGuest: boolean;
  senderDomain: string;
  fromAddress: string;
  fromName: string;
  whatsappNumber: string;
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  businessEmails: [],
  notifyBusiness: true,
  notifyGuest: true,
  senderDomain: "",
  fromAddress: "",
  fromName: "Lacam Lodge",
  whatsappNumber: "",
};

export function normalizeSettings(value: unknown): NotificationSettings {
  const raw = (value ?? {}) as Partial<Record<keyof NotificationSettings, unknown>>;
  const emails = Array.isArray(raw.businessEmails)
    ? raw.businessEmails.filter((e): e is string => typeof e === "string" && e.includes("@"))
    : [];
  return {
    businessEmails: emails,
    notifyBusiness: raw.notifyBusiness !== false,
    notifyGuest: raw.notifyGuest !== false,
    senderDomain: typeof raw.senderDomain === "string" ? raw.senderDomain.trim() : "",
    fromAddress: typeof raw.fromAddress === "string" ? raw.fromAddress.trim() : "",
    fromName:
      typeof raw.fromName === "string" && raw.fromName.trim() ? raw.fromName.trim() : "Lacam Lodge",
    whatsappNumber:
      typeof raw.whatsappNumber === "string" ? raw.whatsappNumber.replace(/[^\d+]/g, "") : "",
  };
}

export type MailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
};

/**
 * Sends through Lovable's managed email API. Returns a reason instead of throwing so a
 * reservation is never lost because of a mail problem.
 */
export async function sendMail(
  settings: NotificationSettings,
  mail: MailInput,
): Promise<{ sent: boolean; reason?: string }> {
  const apiKey = process.env["LOVABLE_API_KEY"];
  if (!apiKey) return { sent: false, reason: "email_not_configured" };
  const domain = settings.senderDomain;
  const from = settings.fromAddress || (domain ? `bookings@${domain}` : "");
  if (!domain || !from) return { sent: false, reason: "sender_domain_missing" };

  try {
    await sendLovableEmail(
      {
        to: mail.to,
        from: `${settings.fromName} <${from}>`,
        sender_domain: domain,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        purpose: "transactional",
        idempotency_key: mail.idempotencyKey,
      },
      { apiKey, idempotencyKey: mail.idempotencyKey },
    );
    return { sent: true };
  } catch (err) {
    const reason = (err instanceof EmailAPIError ? err.code : null) ?? "send_failed";
    console.error("email send failed", reason, err);
    return { sent: false, reason };
  }
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type ConfirmationEmailData = {
  reference: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  rooms: string[];
  total: number;
  currency: string;
  pdfUrl: string | null;
  specialRequests?: string | null;
};

export function guestConfirmationEmail(d: ConfirmationEmailData) {
  const rooms = d.rooms.map((r) => `<li>${esc(r)}</li>`).join("");
  const pdf = d.pdfUrl
    ? `<p style="margin:24px 0"><a href="${esc(d.pdfUrl)}" style="background:#1f4733;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">Download your PDF confirmation</a></p>`
    : "";
  const html = `<!doctype html><html><body style="background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#1c1c1c">
  <div style="max-width:560px;margin:0 auto;padding:28px 24px">
    <h1 style="font-size:22px;margin:0 0 8px">Your booking is confirmed</h1>
    <p style="margin:0 0 18px">Dear ${esc(d.guestName)}, thank you for choosing Lacam Lodge. Your reservation reference is <strong>${esc(d.reference)}</strong>.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <tr><td style="padding:6px 0">Check-in</td><td style="padding:6px 0;text-align:right"><strong>${esc(d.checkIn)}</strong></td></tr>
      <tr><td style="padding:6px 0">Check-out</td><td style="padding:6px 0;text-align:right"><strong>${esc(d.checkOut)}</strong></td></tr>
      <tr><td style="padding:6px 0">Nights</td><td style="padding:6px 0;text-align:right"><strong>${d.nights}</strong></td></tr>
      <tr><td style="padding:6px 0">Guests</td><td style="padding:6px 0;text-align:right"><strong>${d.guests}</strong></td></tr>
      <tr><td style="padding:6px 0">Total</td><td style="padding:6px 0;text-align:right"><strong>${esc(d.currency)} ${d.total.toFixed(2)}</strong></td></tr>
    </table>
    <p style="margin:18px 0 6px;font-size:14px"><strong>Rooms</strong></p>
    <ul style="margin:0;padding-left:18px;font-size:14px">${rooms}</ul>
    ${pdf}
    <p style="font-size:13px;color:#555">Check-in from 14:00, check-out by 10:00. Reply to this email if anything about your stay changes.</p>
  </div></body></html>`;
  const text = `Your booking is confirmed.\nReference: ${d.reference}\n${d.checkIn} to ${d.checkOut} (${d.nights} nights, ${d.guests} guests)\nRooms: ${d.rooms.join(", ")}\nTotal: ${d.currency} ${d.total.toFixed(2)}${d.pdfUrl ? `\nPDF: ${d.pdfUrl}` : ""}`;
  return { subject: `Booking confirmed — ${d.reference} · Lacam Lodge`, html, text };
}

export function businessAlertEmail(d: ConfirmationEmailData & { email: string; phone: string }) {
  const html = `<!doctype html><html><body style="background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#1c1c1c">
  <div style="max-width:560px;margin:0 auto;padding:28px 24px">
    <h1 style="font-size:20px;margin:0 0 10px">New reservation ${esc(d.reference)}</h1>
    <p style="margin:0 0 12px;font-size:14px">${esc(d.guestName)} · ${esc(d.email || "no email")} · ${esc(d.phone || "no phone")}</p>
    <p style="margin:0 0 12px;font-size:14px">${esc(d.checkIn)} → ${esc(d.checkOut)} · ${d.nights} night(s) · ${d.guests} guest(s)</p>
    <p style="margin:0 0 12px;font-size:14px">Rooms: ${esc(d.rooms.join(", "))}</p>
    <p style="margin:0 0 12px;font-size:14px">Total: <strong>${esc(d.currency)} ${d.total.toFixed(2)}</strong></p>
    ${d.specialRequests ? `<p style="margin:0 0 12px;font-size:14px">Requests: ${esc(d.specialRequests)}</p>` : ""}
    ${d.pdfUrl ? `<p style="font-size:14px"><a href="${esc(d.pdfUrl)}">Guest PDF confirmation</a></p>` : ""}
  </div></body></html>`;
  const text = `New reservation ${d.reference}\n${d.guestName} ${d.email} ${d.phone}\n${d.checkIn} -> ${d.checkOut} (${d.nights} nights, ${d.guests} guests)\nRooms: ${d.rooms.join(", ")}\nTotal: ${d.currency} ${d.total.toFixed(2)}`;
  return { subject: `New booking ${d.reference} — ${d.checkIn}`, html, text };
}
