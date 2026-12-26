import {Link, Outlet, createRootRoute, useLocation} from "@tanstack/react-router";
import {TanStackRouterDevtools} from "@tanstack/react-router-devtools";
import {useEffect} from "react";

import {ExternalLink} from "@/components/external-link";
import {getCurrentDoc} from "@/lib/docs";

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFound,
});

const GITHUB = "https://github.com/turnerjw/gen-gen";
const NPM = "https://www.npmjs.com/package/@trnr/gen-gen";
const HOME_TITLE = "gen-gen | Type-Safe Test Factory Generator";

const navLinkClass =
  "flex h-full items-center px-2 text-xs uppercase tracking-nav text-docs-text no-underline transition-colors hover:text-background sm:px-4";
const activeNavLink = {className: "text-background shadow-[inset_0_-3px_0_hsl(var(--primary))]"};
const footerLinkClass =
  "text-xs uppercase tracking-nav text-docs-muted no-underline transition-colors hover:text-background";

function pageTitle(pathname: string): string {
  if (pathname === "/") {
    return HOME_TITLE;
  }
  const name = pathname.startsWith("/playground") ? "Playground" : getCurrentDoc(pathname)?.title;
  return `${name ?? "Page not found"} | gen-gen`;
}

function RootLayout() {
  const {pathname} = useLocation();

  useEffect(() => {
    document.title = pageTitle(pathname);
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:bg-background focus:px-3 focus:py-2 focus:text-foreground"
      >
        Skip to content
      </a>

      <header className="fixed inset-x-0 top-0 z-40 flex h-[var(--header-height)] items-center justify-between border-b border-docs-divider bg-foreground pl-4 pr-2 sm:pl-8 sm:pr-4">
        <Link to="/" className="whitespace-nowrap font-display text-2xl uppercase text-background no-underline">
          gen<span className="text-primary">-</span>gen
        </Link>
        <nav aria-label="Primary" className="flex h-full items-center">
          <Link to="/docs" className={navLinkClass} activeProps={activeNavLink}>Docs</Link>
          <Link to="/playground" className={navLinkClass} activeProps={activeNavLink}>Playground</Link>
          {/* The footer has this link too, and a phone has no room for it here. */}
          <ExternalLink className={`${navLinkClass} max-sm:hidden`} href={NPM}>npm</ExternalLink>
          <ExternalLink className={navLinkClass} href={GITHUB}>GitHub</ExternalLink>
        </nav>
      </header>

      <main id="main-content" tabIndex={-1} className="mt-[var(--header-height)] flex-1 outline-none">
        <Outlet />
      </main>

      <footer className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6 border-t border-docs-divider bg-foreground px-4 py-8 sm:px-8">
        <div>
          <div className="font-display text-3xl uppercase text-background">
            gen<span className="text-primary">-</span>gen
          </div>
          <p className="mt-2 text-xs uppercase tracking-label text-docs-muted">Type-safe test factory generator</p>
        </div>
        <div className="flex gap-6">
          <ExternalLink href={GITHUB} className={footerLinkClass}>GitHub</ExternalLink>
          <ExternalLink href={NPM} className={footerLinkClass}>npm</ExternalLink>
        </div>
      </footer>
      <TanStackRouterDevtools position="bottom-right" />
    </div>
  );
}

function NotFound() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-16 sm:px-8">
      <h1 className="font-display text-4xl uppercase text-docs-heading">Page not found</h1>
      <p className="text-docs-text">
        Try the{" "}
        <Link to="/docs" className="text-docs-link underline underline-offset-4 hover:text-background">docs</Link>
        {" "}or the{" "}
        <Link to="/playground" className="text-docs-link underline underline-offset-4 hover:text-background">playground</Link>.
      </p>
    </div>
  );
}
