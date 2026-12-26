import {Link, createFileRoute} from "@tanstack/react-router";
import {useState} from "react";

import {CopyButton} from "@/components/copy-button";
import {GuidedDemo} from "@/components/guided-demo";
import {buttonVariants} from "@/components/ui/button";
import {cn} from "@/lib/utils";

export const Route = createFileRoute("/")({
  component: HomePage,
});

const INSTALL = "npm install -D @trnr/gen-gen @faker-js/faker";

const WARM_GRADIENT =
  "radial-gradient(ellipse at 10% 90%, hsla(15, 100%, 72%, 0.7) 0%, transparent 50%), radial-gradient(ellipse at 90% 10%, hsla(345, 100%, 78%, 0.5) 0%, transparent 45%), radial-gradient(ellipse at 55% 55%, hsla(0, 100%, 68%, 0.35) 0%, transparent 60%), hsl(345, 100%, 50%)";
const DARK_GRADIENT =
  "radial-gradient(ellipse at 0% 0%, hsla(345, 100%, 55%, 0.5) 0%, transparent 55%), radial-gradient(ellipse at 100% 100%, hsla(345, 80%, 45%, 0.35) 0%, transparent 50%), hsl(0, 0%, 4%)";

function HomePage() {
  // Anything that moves for more than five seconds needs a way to stop it.
  const [playing, setPlaying] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_18px_minmax(0,1fr)]">
      {/* What it is, why, and how to install it */}
      <div className="on-primary grid grid-cols-[1fr_12fr] grid-rows-[1fr_auto_auto] gap-[3px] bg-foreground sm:grid-cols-[1fr_8fr] lg:sticky lg:top-[var(--header-height)] lg:h-[calc(100vh-var(--header-height))] lg:min-h-[600px]">
        <div className="rounded-br-lg bg-primary" />
        <div className="flex min-h-[260px] flex-col items-start justify-end rounded-bl-lg bg-primary px-6 py-8 sm:min-h-[380px] sm:px-10 lg:min-h-0 lg:px-12 lg:py-10">
          <h1 className="font-display text-[22vw] uppercase leading-[0.88] tracking-[-0.04em] text-foreground lg:text-[clamp(96px,10.5vw,200px)]">
            gen_gen
          </h1>
          <p className="mt-4 text-sm uppercase tracking-label text-foreground sm:tracking-display">
            The generator for test data generators
          </p>
        </div>

        <div className="rounded-r-lg bg-primary" />
        <div className="rounded-l-lg px-6 py-8 sm:px-10 lg:px-12" style={{background: WARM_GRADIENT}}>
          <div className="max-w-[440px] space-y-3 text-lg leading-relaxed text-foreground">
            <p>You already wrote the types. Stop hand-writing the data.</p>
            <p className="font-bold">
              gen-gen reads your types and writes your factories. Random by default. Overridable when it matters.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/docs" className={cn(buttonVariants({variant: "dark"}))}>Get started</Link>
            <Link to="/playground" className={cn(buttonVariants({variant: "darkOutline"}))}>Open the playground</Link>
          </div>
        </div>

        <div className="rounded-tr-lg bg-primary" />
        <div
          className="flex min-w-0 flex-wrap items-end justify-between gap-x-6 gap-y-4 rounded-tl-lg px-6 py-8 sm:px-10 lg:px-12 [&_:focus-visible]:outline-background"
          style={{background: DARK_GRADIENT}}
        >
          <div className="min-w-0">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-label text-syntax-punctuation">Install</h2>
            <code className="block break-words text-base text-syntax-identifier">
              <span aria-hidden="true" className="select-none text-docs-link">$ </span>
              {INSTALL}
            </code>
          </div>
          <CopyButton text={INSTALL} what="the install command" className="bg-foreground" />
        </div>
      </div>

      <Ticker playing={playing} />

      <div className="min-w-0 bg-syntax-surface text-syntax-identifier">
        <GuidedDemo playing={playing} onPlayingChange={setPlaying} />
      </div>
    </div>
  );
}

const TICKER_TEXTS = [
  "Type-safe",
  "Zero boilerplate",
  "Faker powered",
  "Fresh every run",
  "Surgical overrides",
  "Inferred, not written",
  "No stale fixtures",
];

/** Runs down between the columns, or across when they stack. */
function Ticker({playing}: {playing: boolean}) {
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden bg-foreground lg:sticky lg:top-[var(--header-height)] lg:h-[calc(100vh-var(--header-height))]"
    >
      <div
        className="flex w-max animate-[ticker-x_60s_linear_infinite] motion-reduce:animate-none lg:w-auto lg:animate-[ticker_40s_linear_infinite] lg:flex-col lg:motion-reduce:animate-none"
        style={{animationPlayState: playing ? "running" : "paused"}}
      >
        {[0, 1, 2, 3].flatMap((copy) =>
          TICKER_TEXTS.map((text) => (
            <span
              key={`${copy}-${text}`}
              className="whitespace-nowrap px-4 py-1.5 text-[13px] font-bold uppercase tracking-ticker text-background lg:px-0 lg:py-4 lg:leading-[18px] lg:[writing-mode:vertical-lr]"
            >
              {text}
            </span>
          )),
        )}
      </div>
    </div>
  );
}
