import logo from "@/assets/lacam-logo.webp";

export function SiteFooter() {
  return (
    <footer className="border-t border-border/60 bg-secondary/40">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-5 py-10 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <img src={logo} alt="Lacam Lodge" className="h-10 w-auto" />
        <p>Reservations confirmed instantly · Rates in USD</p>
        <p>© {new Date().getFullYear()} Lacam Lodge</p>
      </div>
    </footer>
  );
}
