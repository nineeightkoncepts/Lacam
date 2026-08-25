import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  head: () => ({
    meta: [
      { title: "Notification settings — Lacam Lodge" },
      {
        name: "description",
        content: "Choose which addresses receive booking alerts and how guests are notified.",
      },
      { property: "og:title", content: "Notification settings — Lacam Lodge" },
      {
        property: "og:description",
        content: "Business booking alerts, guest confirmation emails and WhatsApp settings.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});

type Settings = {
  businessEmails: string[];
  notifyBusiness: boolean;
  notifyGuest: boolean;
  senderDomain: string;
  fromAddress: string;
  fromName: string;
  whatsappNumber: string;
};

const EMPTY: Settings = {
  businessEmails: [],
  notifyBusiness: true,
  notifyGuest: true,
  senderDomain: "",
  fromAddress: "",
  fromName: "Lacam Lodge",
  whatsappNumber: "",
};

const field =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base text-foreground sm:h-10 sm:text-sm";

function SettingsPage() {
  const stored = useQuery({
    queryKey: ["settings", "notifications"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("settings")
        .select("value")
        .eq("key", "notifications")
        .maybeSingle();
      if (error) throw error;
      return (data?.value ?? null) as Partial<Settings> | null;
    },
  });

  const [form, setForm] = useState<Settings>(EMPTY);
  const [emailsText, setEmailsText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!stored.data) return;
    const next = { ...EMPTY, ...stored.data } as Settings;
    setForm(next);
    setEmailsText((next.businessEmails ?? []).join(", "));
  }, [stored.data]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    const businessEmails = emailsText
      .split(/[,\s;]+/)
      .map((s) => s.trim())
      .filter((s) => s.includes("@"));
    const value = { ...form, businessEmails };
    const { error } = await supabase
      .from("settings")
      .upsert({ key: "notifications", value }, { onConflict: "key" });
    setSaving(false);
    if (error) {
      setStatus(
        error.message.includes("row-level")
          ? "Only administrators can change notification settings."
          : "We couldn't save those settings. Please try again.",
      );
      return;
    }
    setForm(value);
    setStatus("Saved.");
  }

  return (
    <div className="max-w-2xl">
      <h1 className="font-display text-2xl text-foreground">Notifications</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Decide who on the lodge side is alerted about new reservations, and how guests receive
        their confirmation.
      </p>

      {status && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-border bg-secondary/50 px-4 py-2 text-sm text-foreground"
        >
          {status}
        </p>
      )}

      <form onSubmit={save} className="mt-6 space-y-5 rounded-2xl border border-border bg-card p-5">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Business notification emails</span>
          <input
            value={emailsText}
            onChange={(e) => setEmailsText(e.target.value)}
            placeholder="reservations@lacamlodge.com, manager@lacamlodge.com"
            className={field}
          />
          <span className="text-xs text-muted-foreground">
            Comma separated. Everyone listed gets an alert with the guest details for each booking.
          </span>
        </label>

        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={form.notifyBusiness}
            onChange={(e) => setForm({ ...form, notifyBusiness: e.target.checked })}
            className="size-4 accent-[var(--primary)]"
          />
          <span>Send booking alerts to the lodge</span>
        </label>

        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={form.notifyGuest}
            onChange={(e) => setForm({ ...form, notifyGuest: e.target.checked })}
            className="size-4 accent-[var(--primary)]"
          />
          <span>Email guests their confirmation and PDF link</span>
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Sending domain</span>
            <input
              value={form.senderDomain}
              onChange={(e) => setForm({ ...form, senderDomain: e.target.value })}
              placeholder="lacamlodge.com"
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">From address</span>
            <input
              value={form.fromAddress}
              onChange={(e) => setForm({ ...form, fromAddress: e.target.value })}
              placeholder="bookings@lacamlodge.com"
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">From name</span>
            <input
              value={form.fromName}
              onChange={(e) => setForm({ ...form, fromName: e.target.value })}
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Lodge WhatsApp number</span>
            <input
              value={form.whatsappNumber}
              onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
              placeholder="+256700000000"
              className={field}
            />
            <span className="text-xs text-muted-foreground">
              Shown to guests so they can send their confirmation straight to reception.
            </span>
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="min-h-11 w-full rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60 sm:w-auto"
        >
          {saving ? "Saving…" : "Save settings"}
        </button>
      </form>
    </div>
  );
}
