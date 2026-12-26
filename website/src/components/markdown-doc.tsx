import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type {Language} from "prism-react-renderer";
import {Link} from "@tanstack/react-router";

import {DocsArticle} from "@/components/docs-article";
import {CodeBlock} from "@/components/code-block";
import {ExternalLink} from "@/components/external-link";
import {ScrollArea} from "@/components/scroll-area";
import {slugify} from "@/lib/docs-content";

interface Frontmatter {
  title: string;
  summary: string;
  keywords: string[];
}

function parseFrontmatter(raw: string): {frontmatter: Frontmatter; body: string} {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    return {frontmatter: {title: "", summary: "", keywords: []}, body: raw};
  }

  const yamlBlock = match[1];
  const body = match[2];

  const title = yamlBlock.match(/^title:\s*(.+)$/m)?.[1]?.trim() ?? "";
  const summary = yamlBlock.match(/^summary:\s*(.+)$/m)?.[1]?.trim() ?? "";
  const keywordsMatch = yamlBlock.match(/^keywords:\s*\[([^\]]*)\]/m);
  const keywords = keywordsMatch
    ? keywordsMatch[1].split(",").map((k) => k.trim().replace(/^['"]|['"]$/g, ""))
    : [];

  return {frontmatter: {title, summary, keywords}, body};
}

function extractText(node: React.ReactNode): string {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (!node) return "";
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (typeof node === "object" && "props" in node) {
    return extractText((node as React.ReactElement<{children?: React.ReactNode}>).props.children);
  }
  return "";
}

interface MarkdownDocProps {
  raw: string;
}

export function MarkdownDoc({raw}: MarkdownDocProps) {
  const {frontmatter, body} = parseFrontmatter(raw);

  return (
    <DocsArticle title={frontmatter.title} summary={frontmatter.summary}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({children}) {
            const {className, children: code} = (children as React.ReactElement<{className?: string; children?: React.ReactNode}>).props;
            const language = /language-(\w+)/.exec(className ?? "")?.[1] ?? "text";
            return <CodeBlock language={language as Language} code={extractText(code)} />;
          },
          a({href, children}) {
            if (href?.startsWith("/")) {
              const [to, hash] = href.split("#");
              return <Link to={to} hash={hash}>{children}</Link>;
            }
            return <ExternalLink href={href}>{children}</ExternalLink>;
          },
          h2({children}) {
            return <h2 id={slugify(extractText(children))}>{children}</h2>;
          },
          h3({children}) {
            return <h3 id={slugify(extractText(children))}>{children}</h3>;
          },
          table({children}) {
            return (
              <ScrollArea label="Table">
                <table className="w-full border-collapse text-sm">{children}</table>
              </ScrollArea>
            );
          },
          thead({children}) {
            return <thead className="border-b border-docs-divider">{children}</thead>;
          },
          tr({children}) {
            return <tr className="border-b border-docs-divider">{children}</tr>;
          },
          th({children}) {
            return (
              <th scope="col" className="px-3 py-2 text-left font-semibold text-docs-heading">{children}</th>
            );
          },
          td({children}) {
            return <td className="min-w-[8rem] px-3 py-2 align-top">{children}</td>;
          },
        }}
      >
        {body}
      </ReactMarkdown>
    </DocsArticle>
  );
}
