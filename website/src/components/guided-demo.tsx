import {Link} from "@tanstack/react-router";
import {useEffect, useId, useState, type ReactNode} from "react";

import {HighlightedCode, monochrome} from "@/components/code-block";
import {ScrollArea} from "@/components/scroll-area";
import {Button} from "@/components/ui/button";
import dataGenSource from "@/demo/data-gen.ts?raw";
import type {User} from "@/demo/types";
import typesSource from "@/demo/types.ts?raw";

/*
 * Everything here is real: `demo/data-gen.ts` is what the CLI writes for `demo/types.ts`, and the
 * page runs its `generateUser`. `bun run build` regenerates it.
 */

const NAMES = ["John TypeScript", "Bingus", "Green Gobbler", "Jane Doe", "Captain Override"];

const TYPE_DELAY = 80;
const DELETE_DELAY = 50;
const PAUSE_AFTER_TYPING = 3000;
const PAUSE_AFTER_DELETING = 400;

interface Frame {
  name: number;
  length: number;
  deleting: boolean;
}

function nextFrame({name, length, deleting}: Frame): {frame: Frame; delay: number} {
  if (deleting) {
    return length > 0
      ? {frame: {name, length: length - 1, deleting}, delay: DELETE_DELAY}
      : {frame: {name: (name + 1) % NAMES.length, length: 1, deleting: false}, delay: PAUSE_AFTER_DELETING};
  }
  return length < NAMES[name]!.length
    ? {frame: {name, length: length + 1, deleting}, delay: TYPE_DELAY}
    : {frame: {name, length: length - 1, deleting: true}, delay: PAUSE_AFTER_TYPING};
}

/** Types and deletes the names in turn. */
function useTypewriter(running: boolean): Frame & {text: string} {
  const [frame, setFrame] = useState<Frame>({name: 0, length: NAMES[0]!.length, deleting: false});

  useEffect(() => {
    if (!running) {
      return;
    }
    const next = nextFrame(frame);
    const timer = window.setTimeout(() => setFrame(next.frame), next.delay);
    return () => window.clearTimeout(timer);
  }, [frame, running]);

  return {...frame, text: NAMES[frame.name]!.slice(0, frame.length)};
}

type GenerateDemoUser = typeof import("@/demo/generate-user").generateDemoUser;

/** The generated file and Faker, which the page fetches after its first render. */
function useGenerateDemoUser(): GenerateDemoUser | null {
  const [generate, setGenerate] = useState<GenerateDemoUser | null>(null);

  useEffect(() => {
    let mounted = true;
    void import("@/demo/generate-user").then(({generateDemoUser}) => {
      if (mounted) {
        setGenerate(() => generateDemoUser);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  return generate;
}

const FIELDS = ["id", "name", "email", "role", "logins"] as const satisfies readonly (keyof User)[];

/** What gen-gen wrote, without the helper types above the function. */
const GENERATED = dataGenSource.slice(dataGenSource.indexOf("export function generateUser(")).trim();
const OVERRIDES = /^const FakerOverrides = \{[\s\S]*?^\};/m.exec(dataGenSource)?.[0] ?? "";

export function GuidedDemo({playing, onPlayingChange}: {playing: boolean; onPlayingChange: (playing: boolean) => void}) {
  /** What the visitor typed. It replaces the animation. */
  const [edited, setEdited] = useState<string | null>(null);
  const [regenerated, setRegenerated] = useState(0);
  const typewriter = useTypewriter(playing && edited === null);
  const generate = useGenerateDemoUser();

  const name = edited ?? typewriter.text;
  const user = generate?.(name, 1 + regenerated * NAMES.length + typewriter.name) ?? null;

  return (
    <div className="space-y-10 px-4 py-10 sm:px-8 lg:px-12 lg:py-12">
      <Step title="Feed your types to gen-gen">
        <CodeBox label="types.ts">
          <HighlightedCode code={typesSource.trim()} language="typescript" theme={monochrome} />
        </CodeBox>
      </Step>

      <Step
        title="Use the generator"
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEdited(null);
              onPlayingChange(!(playing && edited === null));
            }}
          >
            {playing && edited === null ? "Pause" : "Play"}
            <span className="sr-only"> animations</span>
          </Button>
        }
      >
        <CodeBox label="user.test.ts">
          <pre className="w-max min-w-full">
            <code>
              <span className="text-syntax-keyword">const</span> user = generateUser({"{"}
              {"\n  "}name: <span className="text-docs-link">"</span>
              <span className="relative inline-flex items-center">
                <input
                  type="text"
                  value={name}
                  onChange={(event) => setEdited(event.target.value)}
                  onFocus={() => setEdited(name)}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={20}
                  className="cursor-text rounded-[3px] bg-primary/15 px-0.5 text-center text-docs-link"
                  style={{width: `calc(${Math.max(name.length, 1)}ch + 4px)`}}
                  aria-label="Edit the name value in the code example"
                />
                {edited === null ? (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-px bottom-[2px] top-[2px] w-[2px] animate-[blink-caret_1s_step-end_infinite] bg-primary motion-reduce:animate-none"
                    style={{animationPlayState: playing ? "running" : "paused"}}
                  />
                ) : null}
              </span>
              <span className="text-docs-link">"</span>
              <span className="text-syntax-comment">{"  // ← edit me"}</span>
              {"\n"}
              {"});"}
            </code>
          </pre>
        </CodeBox>
      </Step>

      <Step
        title="You set the name. gen-gen handled the rest."
        action={
          <Button variant="outline" size="sm" onClick={() => setRegenerated((count) => count + 1)}>
            Regenerate
          </Button>
        }
      >
        <CodeBox label="user">
          <pre className="w-max min-w-full">
            <code>
              {"{\n"}
              {FIELDS.map((field) => (
                <span key={field}>
                  {"  "}
                  <span className="text-syntax-property">{field}:</span>{" "}
                  <span className={field === "name" ? "text-docs-link" : "text-syntax-value"}>
                    {field === "name" ? JSON.stringify(name) : user ? JSON.stringify(user[field]) : "…"}
                  </span>
                  ,
                  {field === "name" ? (
                    <span className="text-syntax-comment max-sm:hidden">{"  // ← your override"}</span>
                  ) : null}
                  {"\n"}
                </span>
              ))}
              {"}"}
            </code>
          </pre>
        </CodeBox>
        <p role="status" className="sr-only">
          {regenerated > 0 && user ? `New values: ${user.email}, ${user.role}, ${user.logins} logins.` : ""}
        </p>
      </Step>

      <Step title="The code it wrote for you">
        <CodeBox label="data-gen.ts">
          <HighlightedCode code={`${OVERRIDES}\n\n${GENERATED}`} language="typescript" theme={monochrome} />
        </CodeBox>
        <p className="mt-4 text-sm text-docs-text">
          <Link to="/playground" className="text-docs-link underline underline-offset-4 hover:text-background">
            Try it with your own types
          </Link>
        </p>
      </Step>
    </div>
  );
}

function Step({title, action, children}: {title: string; action?: ReactNode; children: ReactNode}) {
  return (
    <section>
      <div className="mb-3 flex items-end justify-between gap-4">
        <h2 className="text-balance font-display text-xl uppercase leading-tight tracking-[0.12em] text-background">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Code with its file's name on top. */
function CodeBox({label, children}: {label: string; children: ReactNode}) {
  const id = useId();
  return (
    <figure aria-labelledby={id} className="border border-docs-divider bg-foreground">
      <figcaption id={id} className="border-b border-docs-divider px-4 py-1.5 font-mono text-xs text-docs-muted">
        {label}
      </figcaption>
      <ScrollArea
        label={`${label}, scrollable`}
        className="p-4 font-mono text-xs leading-[1.7] text-syntax-identifier sm:text-[13px]"
      >
        {children}
      </ScrollArea>
    </figure>
  );
}
