import {createFileRoute} from "@tanstack/react-router";
import {useEffect, useId, useMemo, useRef, useState, type ReactNode} from "react";

import {HighlightedCode} from "@/components/code-block";
import {CopyButton} from "@/components/copy-button";
import {ScrollArea} from "@/components/scroll-area";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {cn} from "@/lib/utils";
import {importNames, importTypes, splitOutput} from "@/playground/data-gen";
import {useGenerator} from "@/playground/use-generator";

export const Route = createFileRoute("/playground")({
  component: PlaygroundPage,
});

const STARTER_TYPES = `export interface Address {
  city: string;
  country: string;
}

export interface User {
  id: string;
  email: string;
  age: number;
  role: "admin" | "member";
  address: Address;
  tags: string[];
}
`;

const STARTER_DATA_GEN = `import {faker} from "@faker-js/faker";
import type {Address, User} from "./types";

const FakerOverrides = {
  email: () => faker.internet.email(),
};

/**
 * Generated below - DO NOT EDIT
 */
`;

const TYPING_DELAY = 200;

function PlaygroundPage() {
  const [types, setTypes] = useState(STARTER_TYPES);
  const [dataGen, setDataGen] = useState(STARTER_DATA_GEN);
  const [autoGenerate, setAutoGenerate] = useState(true);
  const [showHelpers, setShowHelpers] = useState(false);
  const {result, failure, generate} = useGenerator();

  const first = useRef(true);
  useEffect(() => {
    if (!autoGenerate) {
      return;
    }
    const timer = window.setTimeout(() => generate({types, dataGen}), first.current ? 0 : TYPING_DELAY);
    first.current = false;
    return () => window.clearTimeout(timer);
  }, [autoGenerate, types, dataGen, generate]);

  const content = result?.content ?? "";
  const shown = useMemo(() => {
    const parts = showHelpers ? null : splitOutput(content);
    if (!parts) {
      return content;
    }
    const lines = parts.helpers.trimEnd().split("\n").length;
    return `${parts.before}// ${lines} lines of helper types and functions\n\n${parts.generators}`;
  }, [content, showHelpers]);

  function applyImport(next: string) {
    setDataGen(next);
    if (!autoGenerate) {
      generate({types, dataGen: next});
    }
  }

  return (
    <div className="bg-docs-surface">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-8 md:py-12">
        <header className="space-y-3 border-b-brand border-docs-divider pb-6">
          <h1 className="font-display text-4xl uppercase leading-none text-docs-heading md:text-5xl">Playground</h1>
          <p className="max-w-3xl text-base text-docs-muted">
            This is the real gen-gen, running in your browser. Edit your types and options, and it writes the same{" "}
            <code className="whitespace-nowrap text-[0.9em] text-docs-text">data-gen.ts</code> as the CLI. Your code never leaves this page.
          </p>
        </header>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Button onClick={() => generate({types, dataGen})}>Generate</Button>
          <Checkbox checked={autoGenerate} onCheckedChange={setAutoGenerate}>Auto-generate</Checkbox>
          <Checkbox checked={showHelpers} onCheckedChange={setShowHelpers}>Show helper code</Checkbox>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="grid min-w-0 gap-4">
            <Editor name="types.ts" hint="Your types" value={types} onChange={setTypes} className="h-[400px]" />
            <Editor
              name="data-gen.ts"
              hint="Imports and options"
              value={dataGen}
              onChange={setDataGen}
              className="h-[320px]"
            />
          </div>

          <section aria-labelledby="output-title" className="flex min-w-0 flex-col border border-docs-divider">
            <div className="flex min-h-12 items-center justify-between gap-4 border-b border-docs-divider bg-foreground px-4 py-2">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                <h2 id="output-title" className="font-mono text-sm text-docs-heading">Generated data-gen.ts</h2>
                <p role="status" className="text-xs text-docs-muted">
                  {result ? countGenerators(content) : failure ? "" : "Loading TypeScript and gen-gen…"}
                </p>
              </div>
              <CopyButton text={content} what="the generated file" />
            </div>
            <ScrollArea label="Generated code" className="h-[480px] bg-syntax-surface lg:h-auto lg:grow lg:basis-0">
              {result ? (
                <HighlightedCode code={shown.trimEnd()} language="tsx" className="p-4 text-sm leading-relaxed" />
              ) : null}
            </ScrollArea>
          </section>
        </div>

        <div aria-live="polite" className="space-y-4">
          {failure ? <Messages title="Generation failed" items={[failure]} /> : null}
          {result?.notImported.length ? (
            <ImportNotice names={result.notImported} onImport={(names) => applyImport(importTypes(dataGen, names))}>
              has no generator, because data-gen.ts doesn't import it.
            </ImportNotice>
          ) : null}
          {result?.namedByImport.length ? (
            <ImportNotice names={result.namedByImport} onImport={(names) => applyImport(importNames(dataGen, names))}>
              is written as import("./types"), because data-gen.ts doesn't import it.
            </ImportNotice>
          ) : null}
          {result?.warnings.length ? <Messages title="gen-gen warnings" items={result.warnings} /> : null}
          {result?.errors.length ? <Messages title="TypeScript errors" items={result.errors} /> : null}
        </div>
      </div>
    </div>
  );
}

function countGenerators(content: string): string {
  const count = splitOutput(content)?.generators.match(/^export function /gm)?.length ?? 0;
  return `${count} ${count === 1 ? "generator" : "generators"}`;
}

interface ImportNoticeProps {
  names: string[];
  onImport: (names: string[]) => void;
  /** What is wrong, as said about each name. */
  children: ReactNode;
}

function ImportNotice({names, onImport, children}: ImportNoticeProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border border-control bg-foreground p-4 text-sm text-docs-text">
      <ul className="space-y-1">
        {names.map((name) => (
          <li key={name}>
            <strong className="text-docs-heading">{name}</strong> {children}
          </li>
        ))}
      </ul>
      <Button variant="outline" size="sm" onClick={() => onImport(names)}>
        Import {names.length === 1 ? "it" : "them"}
      </Button>
    </div>
  );
}

function Messages({title, items}: {title: string; items: string[]}) {
  return (
    <section className="border-l-4 border-primary bg-foreground p-4 text-sm text-docs-text">
      <h2 className="font-bold text-docs-heading">{title}</h2>
      <ul className="mt-2 space-y-1">
        {items.map((item) => (
          <li key={item} className="whitespace-pre-wrap [overflow-wrap:anywhere]">{item}</li>
        ))}
      </ul>
    </section>
  );
}

/** Both layers of the editor need the same metrics, or the caret drifts from the text. */
const EDITOR_TEXT = "font-mono text-base leading-relaxed [tab-size:2] sm:text-sm sm:leading-relaxed";

interface EditorProps {
  name: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  /** Sets the height. */
  className: string;
}

/** A transparent textarea over colored code. */
function Editor({name, hint, value, onChange, className}: EditorProps) {
  const id = useId();
  const highlight = useRef<HTMLDivElement>(null);

  return (
    <section
      aria-labelledby={`${id}-title`}
      className={cn("flex min-w-0 flex-col border border-docs-divider focus-within:border-primary", className)}
    >
      <div className="flex min-h-12 items-center gap-3 border-b border-docs-divider bg-foreground px-4 py-2">
        <h2 id={`${id}-title`} className="font-mono text-sm text-docs-heading">{name}</h2>
        <p id={`${id}-hint`} className="text-xs text-docs-muted">{hint}</p>
      </div>
      <div className="relative flex-1 bg-syntax-surface">
        <div ref={highlight} aria-hidden="true" className="absolute inset-0 overflow-hidden">
          {/* The extra padding lets this layer scroll as far as the textarea, whose scrollbars take up room. */}
          <HighlightedCode code={value} language="typescript" className={`${EDITOR_TEXT} p-4 pb-12 pr-12`} />
        </div>
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onScroll={(event) => {
            highlight.current?.scrollTo(event.currentTarget.scrollLeft, event.currentTarget.scrollTop);
          }}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          aria-label={`${name} editor`}
          aria-describedby={`${id}-hint`}
          className={`absolute inset-0 h-full w-full resize-none bg-transparent p-4 text-transparent caret-primary selection:bg-primary/40 focus-visible:-outline-offset-2 ${EDITOR_TEXT}`}
        />
      </div>
    </section>
  );
}
