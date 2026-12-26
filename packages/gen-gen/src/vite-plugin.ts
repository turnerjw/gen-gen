import path from "node:path";
import {DEFAULT_INPUT, type GenerateResult} from "./generator.js";
import {createWatchGenerator, type WatchGenerator} from "./watch-generator.js";
import {createWatchSchedule} from "./watch-schedule.js";

export interface GenGenPluginOptions {
  input?: string;
  failOnWarn?: boolean;
}

interface ViteLikePluginContext {
  addWatchFile(file: string): void;
}

interface ViteLikeServer {
  watcher: {
    on(event: "change" | "add", listener: (file: string) => void): void;
  };
  ws: {
    send(payload: { type: "full-reload" }): void;
  };
}

interface PluginDeps extends Partial<Pick<WatchGenerator, "files" | "outdated">> {
  generate(options: {
    input?: string;
    cwd?: string;
    write?: boolean;
    failOnWarn?: boolean;
  }): Promise<GenerateResult>;
  warn(message: string): void;
  error(message: string, error: unknown): void;
}

export function createGenGenPlugin(options: GenGenPluginOptions = {}, injected?: PluginDeps) {
  let root = process.cwd();
  let deps = injected;
  let server: ViteLikeServer | undefined;
  let addWatchFile = (_file: string): void => {};
  let watchedFiles = new Set<string>();
  let watchRunCount = 0;
  let triggerFile: string | undefined;
  let failure: {error: unknown} | undefined;

  // Vite says what the root is after it creates the plugin.
  const getDeps = (): PluginDeps =>
    (deps ??= {
      ...createWatchGenerator(options.input, root),
      warn: (message) => console.warn(message),
      error: (message, error) => console.error(message, error),
    });

  async function runGeneration(): Promise<GenerateResult> {
    const {generate, warn} = getDeps();
    const trigger = triggerFile;
    triggerFile = undefined;
    watchRunCount += 1;
    const startedAt = Date.now();
    const result = await generate({
      input: options.input,
      cwd: root,
      write: true,
      failOnWarn: options.failOnWarn,
    });

    for (const warning of result.warnings) {
      warn(`[gen-gen] ${warning}`);
    }

    if (process.env.GEN_GEN_WATCH_DIAGNOSTICS === "1") {
      if (trigger) {
        warn(`[gen-gen] vite watch trigger: ${path.resolve(trigger)}`);
      }
      const elapsedMs = Date.now() - startedAt;
      warn(
        `[gen-gen] vite watch run #${watchRunCount} metrics: ${elapsedMs}ms, changed=${result.changed}, warnings=${result.warnings.length}, watched=${result.watchedFiles.length}`,
      );
    }

    return result;
  }

  function watch(files: string[]): void {
    const known = watchedFiles;
    watchedFiles = new Set(files.map((file) => path.resolve(file)));
    for (const file of watchedFiles) {
      addWatchFile(file);
      // It may have changed after the run read it, when changes to it were still being ignored.
      if (server && !known.has(file) && getDeps().outdated?.(file)) {
        void schedule.change();
      }
    }
  }

  const schedule = createWatchSchedule(async () => {
    failure = undefined;
    try {
      const result = await runGeneration();
      watch(result.watchedFiles);
      if (result.changed) {
        server?.ws.send({type: "full-reload"});
      }
    } catch (error) {
      failure = {error};
      watch(getDeps().files?.() ?? [...watchedFiles, path.resolve(root, options.input ?? DEFAULT_INPUT)]);
      if (server) {
        getDeps().error("[gen-gen] generation failed during watch", error);
      }
    }
  });

  return {
    name: "gen-gen",

    configResolved(config: { root: string }) {
      root = config.root;
    },

    async buildStart(this: ViteLikePluginContext) {
      addWatchFile = (file) => this.addWatchFile(file);
      await schedule.start();
      // A build must fail. The dev server logs the error and waits for a fix.
      if (failure && !server) {
        throw failure.error;
      }
    },

    configureServer(viteServer: ViteLikeServer) {
      server = viteServer;
      const onChange = async (file: string): Promise<void> => {
        if (watchedFiles.has(path.resolve(file))) {
          triggerFile = file;
          await schedule.change();
        }
      };
      server.watcher.on("change", onChange);
      // A type file that was missing, or that was deleted and is back.
      server.watcher.on("add", onChange);
    },
  };
}

export function genGenPlugin(options: GenGenPluginOptions = {}) {
  return createGenGenPlugin(options);
}
