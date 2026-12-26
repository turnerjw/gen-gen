import {Highlight, themes, type Language, type PrismTheme} from "prism-react-renderer";

import {ScrollArea} from "@/components/scroll-area";
import {cn} from "@/lib/utils";

/** The homepage keeps its code gray, so that red marks only what you edit. */
export const monochrome: PrismTheme = {
  plain: {color: "hsl(var(--syntax-identifier))"},
  styles: [
    {types: ["comment"], style: {color: "hsl(var(--syntax-comment))"}},
    {types: ["keyword"], style: {color: "hsl(var(--syntax-keyword))"}},
    {types: ["punctuation", "operator"], style: {color: "hsl(var(--syntax-punctuation))"}},
    {types: ["string", "number", "boolean"], style: {color: "hsl(var(--syntax-value))"}},
  ],
};

interface HighlightedCodeProps {
  code: string;
  language: Language;
  theme?: PrismTheme;
  className?: string;
}

/** Colored code without a box around it. */
export function HighlightedCode({code, language, theme = themes.vsDark, className}: HighlightedCodeProps) {
  return (
    <Highlight code={code} language={language} theme={theme}>
      {({tokens, getLineProps, getTokenProps}) => (
        <pre className={cn("m-0 w-max min-w-full", className)} style={{color: theme.plain.color}}>
          <code>
            {tokens.map((line, lineIndex) => (
              <div key={lineIndex} {...getLineProps({line})}>
                {line.length === 1 && line[0]?.empty
                  ? "\n"
                  : line.map((token, tokenIndex) => <span key={tokenIndex} {...getTokenProps({token})} />)}
              </div>
            ))}
          </code>
        </pre>
      )}
    </Highlight>
  );
}

interface CodeBlockProps {
  code: string;
  language: Language;
}

export function CodeBlock({code, language}: CodeBlockProps) {
  return (
    <ScrollArea label="Code example" className="rounded-[6px] border border-docs-divider bg-syntax-surface">
      <HighlightedCode code={code.trimEnd()} language={language} className="p-4 text-sm leading-relaxed" />
    </ScrollArea>
  );
}
