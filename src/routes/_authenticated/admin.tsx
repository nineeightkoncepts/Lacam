import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { fetchAccess } from "@/lib/admin-data";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Management portal — Lacam Lodge" },
      { name: "description", content: "Lacam Lodge staff portal: reservations, availability calendar and reporting." },
      { property: "og:title", content: "Management portal — Lacam Lodge" },
      { property: "og:description", content: "Lacam Lodge staff portal: reservations, availability calendar and reporting." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminLayout,
});

const NAV = [
  { to: "/admin", label: "Dashboard", exact: true },
  { to: "/admin/reservations", label: "Reservations", exact: false },
  { to: "/admin/calendar", label: "Calendar", exact: false },
  { to: "/admin/reports", label: "Reports", exact: false },
  { to: "/admin/settings", label: "Notifications", exact: false },
] as const;

function AdminLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const access = useQuery({ queryKey: ["access"], queryFn: fetchAccess });

  async function signOut() {
    await supabase.auth.signOut();
    queryClient.clear();
    navigate({ to: "/auth" });
  }

  async function claimAdmin() {
    const { error } = await supabase.rpc("claim_initial_admin");
    if (!error) await access.refetch();
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex flex-col leading-none">
            <span className="font-display text-lg tracking-tight">Lacam Lodge</span>
            <span className="text-[0.65rem] uppercase tracking-[0.3em] text-muted-foreground">
              Management portal
            </span>
          </div>
          <nav className="flex flex-wrap items-center gap-1 text-sm">
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: item.exact }}
                className="rounded-full px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
                activeProps={{ className: "bg-secondary text-secondary-foreground" }}
              >
                {item.label}
              </Link>
            ))}
            <Link to="/" className="rounded-full px-3 py-1.5 text-muted-foreground hover:text-foreground">
              Website
            </Link>
            <button
              onClick={signOut}
              className="rounded-full border border-border px-3 py-1.5 text-muted-foreground hover:text-foreground"
            >
              Sign out
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-5 py-8">
        {access.isLoading ? (
          <p className="text-sm text-muted-foreground">Checking your access…</p>
        ) : access.data?.is_staff ? (
          <Outlet />
        ) : (
          <div className="rounded-2xl border border-border bg-card p-6">
            <h1 className="font-display text-2xl">No staff access yet</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your account is signed in but has not been granted a staff role. Ask an administrator to
              grant you access.
            </p>
            {access.data?.staff_exists === false && (
              <button
                onClick={claimAdmin}
                className="mt-4 rounded-full bg-primary px-5 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Claim administrator access (first user only)
              </button>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
