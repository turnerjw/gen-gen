import {describe, expect, test} from "bun:test";
import path from "node:path";

import {createGenGenPlugin} from "../src/vite-plugin.js";
import type {GenerateResult} from "../src/generator.js";

function createResult(overrides: Partial<GenerateResult> = {}): GenerateResult {
  return {
    inputPath: "/tmp/data-gen.ts",
    changed: false,
    content: "",
    watchedFiles: [],
    warnings: [],
    ...overrides,
  };
}

describe("vite plugin", () => {
  test("buildStart generates and registers watch files", async () => {
    const generatedOptions: Array<Record<string, unknown>> = [];
    const watched: string[] = [];

    const plugin = createGenGenPlugin(
      {
        input: "example/data-gen.ts",
        failOnWarn: true,
      },
      {
        async generate(options) {
          generatedOptions.push(options as Record<string, unknown>);
          return createResult({
            watchedFiles: ["/tmp/a.ts", "/tmp/b.ts"],
            warnings: ["warn 1"],
          });
        },
        warn() {},
        error() {},
      },
    );

    plugin.configResolved({root: "/workspace/project"});
    await plugin.buildStart.call({
      addWatchFile(file: string) {
        watched.push(file);
      },
    });

    expect(watched).toEqual(["/tmp/a.ts", "/tmp/b.ts"]);
    expect(generatedOptions).toHaveLength(1);
    expect(generatedOptions[0]?.cwd).toBe("/workspace/project");
    expect(generatedOptions[0]?.write).toBeTrue();
    expect(generatedOptions[0]?.failOnWarn).toBeTrue();
  });

  test("configureServer regenerates and reloads only for watched changed files", async () => {
    const reloads: Array<{type: "full-reload"}> = [];
    const listeners: Array<(file: string) => void> = [];
    let generateCall = 0;

    const plugin = createGenGenPlugin(
      {},
      {
        async generate() {
          generateCall += 1;
          if (generateCall === 1) {
            return createResult({watchedFiles: ["/tmp/a.ts"]});
          }
          return createResult({watchedFiles: ["/tmp/a.ts"], changed: true});
        },
        warn() {},
        error() {},
      },
    );

    plugin.configResolved({root: "/workspace/project"});
    await plugin.buildStart.call({
      addWatchFile() {},
    });

    plugin.configureServer({
      watcher: {
        on(_event, listener) {
          listeners.push(listener);
        },
      },
      ws: {
        send(payload) {
          reloads.push(payload);
        },
      },
    });

    const onChange = listeners[0];
    expect(onChange).toBeDefined();

    await onChange?.("/tmp/not-watched.ts");
    expect(generateCall).toBe(1);
    expect(reloads).toHaveLength(0);

    await onChange?.(path.resolve("/tmp/a.ts"));
    expect(generateCall).toBe(2);
    expect(reloads).toEqual([{type: "full-reload"}]);
  });

  test("configureServer logs error when generation fails during watch", async () => {
    const listeners: Array<(file: string) => void> = [];
    const errors: Array<{message: string; error: unknown}> = [];
    let generateCall = 0;

    const plugin = createGenGenPlugin(
      {},
      {
        async generate() {
          generateCall += 1;
          if (generateCall === 1) {
            return createResult({watchedFiles: ["/tmp/a.ts"]});
          }
          throw new Error("boom");
        },
        warn() {},
        error(message, error) {
          errors.push({message, error});
        },
      },
    );

    plugin.configResolved({root: "/workspace/project"});
    await plugin.buildStart.call({
      addWatchFile() {},
    });

    plugin.configureServer({
      watcher: {
        on(_event, listener) {
          listeners.push(listener);
        },
      },
      ws: {
        send() {},
      },
    });

    await listeners[0]?.("/tmp/a.ts");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toBe("[gen-gen] generation failed during watch");
  });

  test("changes during a run share one more run, and one reload", async () => {
    const listeners: Array<(file: string) => void> = [];
    let reloads = 0;
    let running = 0;
    let most = 0;
    let runs = 0;

    const plugin = createGenGenPlugin(
      {},
      {
        async generate() {
          runs += 1;
          running += 1;
          most = Math.max(most, running);
          await Bun.sleep(20);
          running -= 1;
          return createResult({watchedFiles: ["/tmp/a.ts"], changed: runs > 1});
        },
        warn() {},
        error() {},
      },
    );
    plugin.configureServer({
      watcher: {on: (_event, listener) => listeners.push(listener)},
      ws: {send: () => (reloads += 1)},
    });
    await plugin.buildStart.call({addWatchFile() {}});

    await Promise.all([listeners[0]?.("/tmp/a.ts"), listeners[0]?.("/tmp/a.ts"), listeners[0]?.("/tmp/a.ts")]);
    expect({most, runs, reloads}).toEqual({most: 1, runs: 2, reloads: 1});
  });

  test("runs again if a file changed while the plugin still ignored it", async () => {
    let runs = 0;
    const plugin = createGenGenPlugin(
      {},
      {
        async generate() {
          runs += 1;
          return createResult({watchedFiles: ["/tmp/a.ts"]});
        },
        outdated: () => runs === 1,
        warn() {},
        error() {},
      },
    );
    plugin.configureServer({watcher: {on() {}}, ws: {send() {}}});
    await plugin.buildStart.call({addWatchFile() {}});
    await Bun.sleep(140);
    expect(runs).toBe(2);
  });

  test("a failed first run fails a build, but the dev server waits for a fix", async () => {
    const failing = {
      async generate(): Promise<GenerateResult> {
        throw new Error("boom");
      },
      files: () => ["/tmp/a.ts"],
      warn() {},
      error() {},
    };
    const watched: string[] = [];
    const context = {addWatchFile: (file: string) => watched.push(file)};

    await expect(createGenGenPlugin({}, failing).buildStart.call(context)).rejects.toThrow("boom");
    expect(watched).toEqual([path.resolve("/tmp/a.ts")]);

    const dev = createGenGenPlugin({}, failing);
    dev.configureServer({watcher: {on() {}}, ws: {send() {}}});
    await dev.buildStart.call(context);
  });

  test("emits watch diagnostics logs when enabled", async () => {
    const listeners: Array<(file: string) => void> = [];
    const warnings: string[] = [];
    let generateCall = 0;

    process.env.GEN_GEN_WATCH_DIAGNOSTICS = "1";
    const plugin = createGenGenPlugin(
      {},
      {
        async generate() {
          generateCall += 1;
          if (generateCall === 1) {
            return createResult({watchedFiles: ["/tmp/a.ts"]});
          }
          return createResult({watchedFiles: ["/tmp/a.ts"], changed: true});
        },
        warn(message) {
          warnings.push(message);
        },
        error() {},
      },
    );

    plugin.configResolved({root: "/workspace/project"});
    await plugin.buildStart.call({
      addWatchFile() {},
    });

    plugin.configureServer({
      watcher: {
        on(_event, listener) {
          listeners.push(listener);
        },
      },
      ws: {
        send() {},
      },
    });

    await listeners[0]?.("/tmp/a.ts");

    expect(warnings.some((message) => message.includes("vite watch trigger:"))).toBeTrue();
    expect(warnings.some((message) => message.includes("vite watch run #2 metrics"))).toBeTrue();
    delete process.env.GEN_GEN_WATCH_DIAGNOSTICS;
  });
});
