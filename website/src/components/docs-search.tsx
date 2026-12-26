import {Dialog} from "@base-ui/react/dialog";
import {Command} from "cmdk";
import {useCallback, useEffect, useMemo, useRef, useState} from "react";

import {useNavigate} from "@tanstack/react-router";

import {type SearchableDoc, searchableDocs} from "@/lib/docs-content";

interface SearchResult {
  doc: SearchableDoc;
  snippet: string;
  matchStart: number;
  hash: string | null;
  sectionHeading: string | null;
}

function getSnippet(body: string, query: string, contextLen = 90): {snippet: string; matchStart: number} | null {
  const lower = body.toLowerCase();
  const idx = lower.indexOf(query.toLowerCase());
  if (idx === -1) return null;

  const start = Math.max(0, idx - Math.floor(contextLen / 2));
  const end = Math.min(body.length, idx + query.length + Math.floor(contextLen / 2));

  let snippet = body.slice(start, end);
  if (start > 0) snippet = `...${snippet}`;
  if (end < body.length) snippet = `${snippet}...`;

  return {snippet, matchStart: idx - start + (start > 0 ? 3 : 0)};
}

function HighlightedSnippet({snippet, query}: {snippet: string; query: string}) {
  if (!query) return <span>{snippet}</span>;

  const parts: {text: string; highlight: boolean}[] = [];
  const lower = snippet.toLowerCase();
  const qLower = query.toLowerCase();
  let cursor = 0;

  while (cursor < snippet.length) {
    const idx = lower.indexOf(qLower, cursor);
    if (idx === -1) {
      parts.push({text: snippet.slice(cursor), highlight: false});
      break;
    }
    if (idx > cursor) {
      parts.push({text: snippet.slice(cursor, idx), highlight: false});
    }
    parts.push({text: snippet.slice(idx, idx + query.length), highlight: true});
    cursor = idx + query.length;
  }

  return (
    <span>
      {parts.map((part, i) =>
        part.highlight ? (
          <span key={i} className="font-bold text-docs-link">
            {part.text}
          </span>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </span>
  );
}

export function DocsSearchTrigger({onClick}: {onClick: () => void}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      className="flex min-h-10 items-center justify-between gap-3 border border-control bg-syntax-surface px-3 text-sm text-docs-text transition-colors hover:border-primary hover:text-background md:min-h-9 md:w-full"
    >
      <span>
        Search<span className="max-md:sr-only"> docs</span>
      </span>
      <kbd className="rounded-[4px] border border-docs-divider bg-foreground px-1.5 py-0.5 font-mono text-xs text-docs-muted max-md:hidden">
        <span aria-hidden="true">⌘K</span>
        <span className="sr-only">Command K</span>
      </kbd>
    </button>
  );
}

export function DocsSearch({open, onOpenChange}: {open: boolean; onOpenChange: (open: boolean) => void}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
    }
  }, [open]);

  // Global keyboard shortcut
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onOpenChange]);

  const results = useMemo<SearchResult[]>(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return [];

    const matches: SearchResult[] = [];

    for (const doc of searchableDocs) {
      // Check title, description, keywords first
      const metaHaystack = [doc.nav.title, doc.nav.description, ...doc.nav.keywords].join(" ");
      const metaMatch = metaHaystack.toLowerCase().includes(normalized);

      // Search through sections to find the best match with its heading
      let bestSection: {snippet: string; matchStart: number; hash: string | null; heading: string | null} | null = null;
      for (const section of doc.sections) {
        const sectionSnippet = getSnippet(section.body, normalized);
        if (sectionSnippet) {
          bestSection = {
            snippet: sectionSnippet.snippet,
            matchStart: sectionSnippet.matchStart,
            hash: section.slug,
            heading: section.heading,
          };
          break;
        }
      }

      if (bestSection) {
        matches.push({
          doc,
          snippet: bestSection.snippet,
          matchStart: bestSection.matchStart,
          hash: bestSection.hash,
          sectionHeading: bestSection.heading,
        });
      } else if (metaMatch) {
        matches.push({doc, snippet: doc.nav.description, matchStart: -1, hash: null, sectionHeading: null});
      }
    }

    return matches;
  }, [query]);

  const handleSelect = useCallback(
    (to: string, hash: string | null) => {
      onOpenChange(false);
      navigate({to, hash: hash ? hash : undefined}).then(() => {
        if (hash) {
          // Give the page a moment to render, then scroll to the heading
          requestAnimationFrame(() => {
            document.getElementById(hash)?.scrollIntoView();
          });
        } else {
          window.scrollTo(0, 0);
        }
      });
    },
    [navigate, onOpenChange],
  );

  const searching = query.trim() !== "";

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Popup
          aria-modal="true"
          initialFocus={inputRef}
          className="fixed inset-x-4 top-[12vh] z-50 mx-auto max-w-lg overflow-hidden rounded-[6px] border border-control bg-foreground shadow-2xl outline-none"
        >
          <Dialog.Title className="sr-only">Search documentation</Dialog.Title>
          <Command label="Search documentation" shouldFilter={false}>
            <div className="flex items-center border-b border-docs-divider">
              <Command.Input
                ref={inputRef}
                value={query}
                onValueChange={setQuery}
                placeholder="Search documentation..."
                className="min-w-0 flex-1 bg-foreground px-4 py-3 text-base text-background placeholder:text-docs-muted focus-visible:-outline-offset-2 sm:text-sm"
              />
              <Dialog.Close className="mr-2 px-2 py-1 text-xs text-docs-muted transition-colors hover:text-background">
                Close
              </Dialog.Close>
            </div>

            {results.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-docs-muted">
                {searching ? "No results found." : "Type to search across all documentation."}
              </p>
            ) : null}
            {/* A listbox must hold options, so it's hidden without any. The input still refers to it. */}
            <Command.List
              label="Search results"
              hidden={results.length === 0}
              className="max-h-[min(400px,60vh)] overflow-y-auto p-2"
            >
              {results.map((result) => {
                const value = `${result.doc.nav.to}${result.hash ? `#${result.hash}` : ""}`;
                return (
                  <Command.Item
                    key={value}
                    value={value}
                    onSelect={() => handleSelect(result.doc.nav.to, result.hash)}
                    className="cursor-pointer border-l-2 border-transparent px-3 py-2 text-sm aria-selected:border-primary aria-selected:bg-docs-surface"
                  >
                    <div className="font-semibold text-background">
                      {result.doc.nav.title}
                      {result.sectionHeading ? (
                        <span className="font-normal text-docs-muted"> &rsaquo; {result.sectionHeading}</span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-xs text-docs-muted">
                      <HighlightedSnippet snippet={result.snippet} query={query.trim()} />
                    </div>
                  </Command.Item>
                );
              })}
            </Command.List>
            <div role="status" className="sr-only">
              {searching ? `${results.length} ${results.length === 1 ? "result" : "results"}` : ""}
            </div>
          </Command>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
