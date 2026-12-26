import {Link, Outlet, createFileRoute, useLocation} from "@tanstack/react-router";
import {useEffect, useMemo, useState} from "react";

import {DocsSearch, DocsSearchTrigger} from "@/components/docs-search";
import {TableOfContents} from "@/components/table-of-contents";
import {docsNav, docsSections, getCurrentDoc} from "@/lib/docs";
import {getHeadingsForRoute} from "@/lib/docs-content";
import {cn} from "@/lib/utils";

export const Route = createFileRoute("/docs")({
  component: DocsLayout,
});

const navSections = docsSections
  .map((section) => ({section, items: docsNav.filter((item) => item.section === section)}))
  .filter(({items}) => items.length > 0);

function DocsLayout() {
  const {pathname} = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  /** Only matters on narrow screens. Wide ones always show the menu. */
  const [menuOpen, setMenuOpen] = useState(false);
  const headings = useMemo(() => getHeadingsForRoute(pathname), [pathname]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  return (
    <div className="grid min-h-[calc(100vh-var(--header-height))] grid-rows-[auto_1fr] bg-docs-surface md:grid-cols-[250px_1fr] md:grid-rows-1 xl:grid-cols-[250px_1fr_220px]">
      <aside
        aria-label="Documentation menu and search"
        className="border-b border-docs-divider bg-foreground p-4 text-sm md:sticky md:top-[var(--header-height)] md:h-[calc(100vh-var(--header-height))] md:overflow-y-auto md:border-b-0 md:border-r"
      >
        <div className="mb-3 px-2 font-display text-lg uppercase tracking-display text-background max-md:hidden">
          Documentation
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="docs-menu"
            onClick={() => setMenuOpen((open) => !open)}
            className="flex min-h-10 min-w-0 flex-1 items-center justify-between gap-2 border border-control bg-syntax-surface px-3 text-left text-docs-text md:hidden"
          >
            <span className="truncate">
              <span className="sr-only">Documentation menu, current page: </span>
              {getCurrentDoc(pathname)?.title ?? "Documentation"}
            </span>
            <svg
              viewBox="0 0 12 12"
              className={cn("h-3 w-3 shrink-0 transition-transform", menuOpen && "rotate-180")}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="m2 4 4 4 4-4" />
            </svg>
          </button>
          <DocsSearchTrigger onClick={() => setSearchOpen(true)} />
        </div>

        <nav id="docs-menu" aria-label="Documentation" className={cn("mt-5 space-y-5 md:block", !menuOpen && "hidden")}>
          {navSections.map(({section, items}) => {
            const labelId = `docs-section-${section.toLowerCase().replace(/\s+/g, "-")}`;
            return (
              <div key={section}>
                <div id={labelId} className="mb-1 px-2 text-xs font-semibold uppercase tracking-nav text-docs-muted">
                  {section}
                </div>
                <ul aria-labelledby={labelId}>
                  {items.map((item) => (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        // Without this, "/docs" counts as the current page on every page below it.
                        activeOptions={{exact: true}}
                        activeProps={{className: "bg-primary font-bold text-foreground"}}
                        inactiveProps={{className: "text-docs-text hover:bg-docs-surface hover:text-background"}}
                        className="block px-2 py-2 transition-colors md:py-1.5"
                      >
                        {item.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="min-w-0 px-4 py-8 sm:px-8 md:px-12 md:py-14 lg:px-16">
        <div className="mx-auto max-w-3xl">
          <Outlet />
        </div>
      </div>

      <div className="hidden p-4 pt-14 xl:sticky xl:top-[var(--header-height)] xl:block xl:h-[calc(100vh-var(--header-height))] xl:overflow-y-auto">
        <TableOfContents headings={headings} />
      </div>

      <DocsSearch open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}
