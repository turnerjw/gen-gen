import {type DocsNavItem, docsNav, getCurrentDoc} from "@/lib/docs";

const modules = import.meta.glob<string>("../content/docs/*.md", {query: "?raw", import: "default", eager: true});

const rawByPath: Record<string, string> = Object.fromEntries(
  Object.entries(modules).map(([path, raw]) => [path.replace("../", "website/src/"), raw]),
);

/**
 * Strip markdown syntax to produce plain text for searching.
 */
function stripMarkdown(md: string): string {
  return (
    md
      // Remove frontmatter
      .replace(/^---[\s\S]*?---\n?/, "")
      // Remove code blocks
      .replace(/```[\s\S]*?```/g, " ")
      // Keep the text of inline code: flags and option names are what people search for
      .replace(/`([^`]*)`/g, "$1")
      // Remove headings markers
      .replace(/^#{1,6}\s+/gm, "")
      // Remove images
      .replace(/!\[.*?\]\(.*?\)/g, " ")
      // Remove links but keep text
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      // Remove bold markers
      .replace(/\*\*/g, "")
      // Remove table borders
      .replace(/^\|[-|]+\|$/gm, " ")
      .replace(/\\?\|/g, " ")
      // Collapse whitespace
      .replace(/\s+/g, " ")
      .trim()
  );
}

export interface SearchableSection {
  heading: string | null;
  slug: string | null;
  body: string;
}

export interface SearchableDoc {
  nav: DocsNavItem;
  body: string;
  sections: SearchableSection[];
}

function buildSections(raw: string): SearchableSection[] {
  const body = raw.replace(/^---[\s\S]*?---\n?/, "");
  const sections: SearchableSection[] = [];
  // Split on h2/h3 headings, keeping the heading in the result
  const parts = body.split(/^(?=#{2,3}\s+)/m);

  for (const part of parts) {
    const headingMatch = part.match(/^(#{2,3})\s+(.+)$/m);
    if (headingMatch) {
      const text = headingMatch[2].replace(/[*_`]/g, "").trim();
      sections.push({
        heading: text,
        slug: slugify(text),
        body: stripMarkdown(part),
      });
    } else {
      // Content before the first heading
      const stripped = stripMarkdown(part);
      if (stripped) {
        sections.push({heading: null, slug: null, body: stripped});
      }
    }
  }
  return sections;
}

export const searchableDocs: SearchableDoc[] = docsNav.map((nav) => {
  const raw = rawByPath[nav.sourcePath] ?? "";
  return {
    nav,
    body: stripMarkdown(raw),
    sections: buildSections(raw),
  };
});

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .trim();
}

export interface TocHeading {
  level: 2 | 3;
  text: string;
  slug: string;
}

function extractHeadings(raw: string): TocHeading[] {
  const body = raw.replace(/^---[\s\S]*?---\n?/, "");
  // Remove code blocks so we don't pick up headings inside them
  const withoutCode = body.replace(/```[\s\S]*?```/g, "");
  const headings: TocHeading[] = [];
  for (const match of withoutCode.matchAll(/^(#{2,3})\s+(.+)$/gm)) {
    const level = match[1].length as 2 | 3;
    const text = match[2].replace(/[*_`]/g, "").trim();
    headings.push({level, text, slug: slugify(text)});
  }
  return headings;
}

export function getHeadingsForRoute(pathname: string): TocHeading[] {
  const doc = getCurrentDoc(pathname);
  if (!doc) return [];
  const raw = rawByPath[doc.sourcePath];
  if (!raw) return [];
  return extractHeadings(raw);
}
