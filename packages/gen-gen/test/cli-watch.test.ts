import {describe, expect, test} from "bun:test";
import path from "node:path";

import {createWatchModeRuntime, type CliOptions} from "../src/cli-core.js";
import type {GenerateResult} from "../src/generator.js";

interface WatchHandle {
  close(): void;
}

function baseOptions(): CliOptions {
  return {
    check: false,
    dryRun: false,
    failOnWarn: false,
    watch: true,
  };
}

function createResult(inputPath: string, watchedFiles: string[]): GenerateResult {
  return {
    inputPath,
    changed: true,
    content: "",
    watchedFiles,
    warnings: [],
  };
}

describe("watch mode runtime", () => {
  test("debounces repeated file events into one generation run", async () => {
    let generateCalls = 0;
    const watchListeners = new Map<string, () => void>();
    const closed = new Set<string>();

    const runtime = createWatchModeRuntime(baseOptions(), {
      watch(file, listener): WatchHandle {
        watchListeners.set(path.resolve(file), listener);
        return {
          close() {
            closed.add(path.resolve(file));
          },
        };
      },
      async generate() {
        generateCalls += 1;
        return createResult("/tmp/data-gen.ts", ["/tmp/a.ts"]);
      },
      log() {},
      warn() {},
      error() {},
      setTimer(callback, delayMs) {
        return setTimeout(callback, delayMs);
      },
      clearTimer(timer) {
        clearTimeout(timer);
      },
    });

    await runtime.run();
    const listener = watchListeners.get(path.resolve("/tmp/a.ts"));
    expect(listener).toBeDefined();

    listener?.();
    listener?.();
    listener?.();

    await Bun.sleep(140);
    expect(generateCalls).toBe(2);
    expect(closed.has(path.resolve("/tmp/a.ts"))).toBeFalse();
    runtime.closeWatchers();
  });

  test("refreshes watchers when watched file set changes", async () => {
    const watchListeners = new Map<string, () => void>();
    const closed = new Set<string>();
    let runIndex = 0;

    const runtime = createWatchModeRuntime(baseOptions(), {
      watch(file, listener): WatchHandle {
        watchListeners.set(path.resolve(file), listener);
        return {
          close() {
            closed.add(path.resolve(file));
            watchListeners.delete(path.resolve(file));
          },
        };
      },
      async generate() {
        runIndex += 1;
        return runIndex === 1
          ? createResult("/tmp/data-gen.ts", ["/tmp/a.ts"])
          : createResult("/tmp/data-gen.ts", ["/tmp/b.ts"]);
      },
      log() {},
      warn() {},
      error() {},
      setTimer(callback, delayMs) {
        return setTimeout(callback, delayMs);
      },
      clearTimer(timer) {
        clearTimeout(timer);
      },
    });

    await runtime.run();
    expect(watchListeners.has(path.resolve("/tmp/a.ts"))).toBeTrue();

    watchListeners.get(path.resolve("/tmp/a.ts"))?.();
    await Bun.sleep(140);

    expect(closed.has(path.resolve("/tmp/a.ts"))).toBeTrue();
    expect(watchListeners.has(path.resolve("/tmp/b.ts"))).toBeTrue();
    runtime.closeWatchers();
  });

  test("queues one rerun when changes happen during active generation", async () => {
    let resolveFirstRun: (() => void) | undefined;
    let runCount = 0;
    const watchListeners = new Map<string, () => void>();

    const runtime = createWatchModeRuntime(baseOptions(), {
      watch(file, listener): WatchHandle {
        watchListeners.set(path.resolve(file), listener);
        return {
          close() {},
        };
      },
      async generate() {
        runCount += 1;
        if (runCount === 1) {
          await new Promise<void>((resolve) => {
            resolveFirstRun = resolve;
          });
        }
        return createResult("/tmp/data-gen.ts", ["/tmp/a.ts"]);
      },
      log() {},
      warn() {},
      error() {},
      setTimer(callback, delayMs) {
        return setTimeout(callback, delayMs);
      },
      clearTimer(timer) {
        clearTimeout(timer);
      },
    });

    const firstRunPromise = runtime.run();
    await Bun.sleep(20);
    runtime.scheduleRun();
    resolveFirstRun?.();
    await firstRunPromise;
    await Bun.sleep(140);

    expect(runCount).toBe(2);
    runtime.closeWatchers();
  });

  /** A runtime whose runs end when the test says so. */
  function manualRuntime(more: {files?(): string[]; outdated?(file: string): boolean} = {}) {
    const watching = new Set<string>();
    const errors: string[] = [];
    const runs: {succeed(...watchedFiles: string[]): void; fail(message: string): void}[] = [];
    const runtime = createWatchModeRuntime(baseOptions(), {
      watch(file): WatchHandle {
        watching.add(file);
        return {close: () => watching.delete(file)};
      },
      generate: () =>
        new Promise((resolve, reject) => {
          runs.push({
            succeed: (...files) => resolve(createResult("/tmp/data-gen.ts", files)),
            fail: (message) => reject(new Error(message)),
          });
        }),
      log() {},
      warn() {},
      error: (message) => errors.push(message),
      setTimer: setTimeout,
      clearTimer: clearTimeout,
      ...more,
    });
    return {runtime, runs, watching, errors};
  }

  test("closing during a run watches nothing and starts nothing when the run ends", async () => {
    const {runtime, runs, watching} = manualRuntime();
    const run = runtime.run();
    runtime.scheduleRun();
    runtime.closeWatchers();
    runs[0]!.succeed("/tmp/a.ts");
    await run;
    await Bun.sleep(140);

    expect(watching.size).toBe(0);
    expect(runs).toHaveLength(1);
  });

  test("a failed run still watches what it read", async () => {
    const {runtime, runs, watching, errors} = manualRuntime({files: () => [path.resolve("/tmp/a.ts")]});
    const run = runtime.run();
    runs[0]!.fail("boom");
    await run;

    expect(errors).toEqual(["[gen-gen] boom"]);
    expect([...watching]).toEqual([path.resolve("/tmp/a.ts")]);
    runtime.closeWatchers();
  });

  test("runs again if a file changed after the run read it and before it was watched", async () => {
    let outdated = true;
    const {runtime, runs} = manualRuntime({outdated: () => outdated});
    const run = runtime.run();
    runs[0]!.succeed("/tmp/a.ts");
    await run;
    outdated = false;
    await Bun.sleep(140);

    expect(runs).toHaveLength(2);
    runtime.closeWatchers();
  });

  test("emits watch diagnostics logs when enabled", async () => {
    const logs: string[] = [];
    const listeners = new Map<string, () => void>();

    process.env.GEN_GEN_WATCH_DIAGNOSTICS = "1";
    const runtime = createWatchModeRuntime(
      baseOptions(),
      {
        watch(file, listener): WatchHandle {
          listeners.set(path.resolve(file), listener);
          return {
            close() {},
          };
        },
        async generate() {
          return createResult("/tmp/data-gen.ts", ["/tmp/a.ts"]);
        },
        log(message) {
          logs.push(message);
        },
        warn() {},
        error() {},
        setTimer(callback, delayMs) {
          return setTimeout(callback, delayMs);
        },
        clearTimer(timer) {
          clearTimeout(timer);
        },
      },
    );

    await runtime.run();
    listeners.get(path.resolve("/tmp/a.ts"))?.();
    await Bun.sleep(140);

    expect(logs.some((message) => message.includes("watch run #1 metrics"))).toBeTrue();
    expect(logs.some((message) => message.includes("watch run #2 metrics"))).toBeTrue();
    expect(logs.some((message) => message.includes("watch trigger:"))).toBeTrue();
    runtime.closeWatchers();
    delete process.env.GEN_GEN_WATCH_DIAGNOSTICS;
  });
});
