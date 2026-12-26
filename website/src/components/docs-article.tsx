import type {PropsWithChildren} from "react";
import {Link, useLocation} from "@tanstack/react-router";

import {ExternalLink} from "@/components/external-link";
import {type DocsNavItem, getAdjacentDocs, getCurrentDoc, getEditUrl} from "@/lib/docs";
import {cn} from "@/lib/utils";

interface DocsArticleProps extends PropsWithChildren {
  title: string;
  summary: string;
}

export function DocsArticle({title, summary, children}: DocsArticleProps) {
  const {pathname} = useLocation();
  const current = getCurrentDoc(pathname);
  const {previous, next} = getAdjacentDocs(pathname);

  return (
    <article>
      <header className="mb-10 space-y-3 border-b-brand border-docs-divider pb-6">
        <h1 className="font-display text-4xl uppercase leading-none text-docs-heading md:text-5xl">{title}</h1>
        <p className="text-base text-docs-muted">{summary}</p>
        {current ? (
          <ExternalLink
            href={getEditUrl(current.sourcePath)}
            className="inline-block text-xs uppercase tracking-nav text-docs-muted underline underline-offset-4 transition-colors hover:text-docs-heading"
          >
            Edit on GitHub
          </ExternalLink>
        ) : null}
      </header>

      <div className="docs-prose min-w-0">{children}</div>

      {previous || next ? (
        <nav aria-label="Pagination" className="mt-16 grid gap-[3px] sm:grid-cols-2">
          {previous ? <PageCard label="Previous" item={previous} className="sm:rounded-l-lg" /> : null}
          {next ? <PageCard label="Next" item={next} className="text-right sm:col-start-2 sm:rounded-r-lg" /> : null}
        </nav>
      ) : null}
    </article>
  );
}

function PageCard({label, item, className}: {label: string; item: DocsNavItem; className: string}) {
  return (
    <Link to={item.to} className={cn("docs-nav-card block p-5", className)}>
      <span className="block text-xs uppercase tracking-nav text-docs-muted">{label}</span>
      <span className="block font-bold text-docs-heading">{item.title}</span>
    </Link>
  );
}
