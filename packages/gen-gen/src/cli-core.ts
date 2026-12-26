import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_INPUT,
  generateDataFile,
  type GenerateResult,
} from "./generator.js";
import {createWatchGenerator, type WatchGenerator} from "./watch-generator.js";
import {createWatchSchedule, type Timers} from "./watch-schedule.js";

export interface CliOptions {
  input?: string;
  cwd?: string;
  check: boolean;
  dryRun: boolean;
  failOnWarn: boolean;
  watch: boolean;
}

interface WatchHandle {
  close(): void;
}

interface WatchDeps extends Timers, Partial<Pick<WatchGenerator, "files" | "outdated">> {
  watch(file: string, listener: () => void): WatchHandle;
  generate(options: {
    input?: string;
    cwd?: string;
    write: boolean;
    failOnWarn: boolean;
  }): Promise<GenerateResult>;
  log(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/**
 * Watches the file's directory. Many editors save by replacing the file, and a watcher on the file
 * itself keeps watching the one that was replaced.
 */
function watchFile(file: string, listener: () => void): WatchHandle {
  const target = fs.existsSync(file) ? fs.realpathSync.native(file) : file;
  const watcher = fs.watch(path.dirname(target), (_event, name) => {
    if (name === null || name === path.basename(target)) {
      listener();
    }
  });
  return watcher.on("error", listener);
}

function createWatchDeps(options: CliOptions): WatchDeps {
  return {
    ...createWatchGenerator(options.input, options.cwd),
    watch: watchFile,
    log: (message) => console.log(message),
    warn: (message) => console.warn(message),
    error: (message) => console.error(message),
    setTimer: setTimeout,
    clearTimer: clearTimeout,
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function inputPathOf(options: CliOptions): string {
  return path.resolve(options.cwd ?? process.cwd(), options.input ?? DEFAULT_INPUT);
}

export function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = {
    check: false,
    dryRun: false,
    failOnWarn: false,
    watch: false,
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === "--input" || arg === "-i") {
      options.input = args[i + 1];
      i += 1;
      continue;
    }

    if (arg === "--cwd") {
      options.cwd = args[i + 1];
      i += 1;
      continue;
    }

    if (arg === "--check") {
      options.check = true;
      continue;
    }

    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if (arg === "--fail-on-warn") {
      options.failOnWarn = true;
      continue;
    }

    if (arg === "--watch" || arg === "-w") {
      options.watch = true;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

export function printHelp(): void {
  console.log(`gen-gen

Usage:
  gen-gen [options]

Options:
  -i, --input <path>  Path to generator source file (default: data-gen.ts)
      --cwd <path>    Working directory to resolve input from
      --check         Exit 1 if generated section is out of date
      --dry-run       Print resulting file content to stdout
      --fail-on-warn  Exit with error if generation emits warnings
  -w, --watch         Regenerate on file changes
  -h, --help          Show this help message
`);
}

export function createWatchModeRuntime(
  options: CliOptions,
  deps: WatchDeps = createWatchDeps(options),
): {
  run(): Promise<void>;
  scheduleRun(): void;
  closeWatchers(): void;
} {
  const watchers = new Map<string, WatchHandle>();
  let runCount = 0;

  const triggerRun = (file?: string): void => {
    if (process.env.GEN_GEN_WATCH_DIAGNOSTICS === "1" && file) {
      deps.log(`[gen-gen] watch trigger: ${path.relative(process.cwd(), path.resolve(file))}`);
    }
    void schedule.change();
  };

  const syncWatchers = (files: string[]): void => {
    const next = new Set(files.map((file) => path.resolve(file)));

    for (const [file, watcher] of watchers) {
      if (!next.has(file)) {
        watcher.close();
        watchers.delete(file);
      }
    }

    for (const file of next) {
      if (watchers.has(file)) {
        continue;
      }

      try {
        watchers.set(file, deps.watch(file, () => triggerRun(file)));
      } catch (error: unknown) {
        deps.error(`[gen-gen] Can't watch ${file}: ${messageOf(error)}`);
      }
      // It may have changed after the run read it and before this began to watch it.
      if (deps.outdated?.(file)) {
        triggerRun(file);
      }
    }
  };

  const generate = async (): Promise<void> => {
    runCount += 1;
    const startedAt = Date.now();
    let files: string[];
    try {
      const result = await deps.generate({
        input: options.input,
        cwd: options.cwd,
        write: true,
        failOnWarn: options.failOnWarn,
      });

      for (const warning of result.warnings) {
        deps.warn(`[gen-gen] ${warning}`);
      }

      const verb = result.changed ? "Generated" : "No changes for";
      deps.log(`[gen-gen] ${verb} ${path.relative(process.cwd(), result.inputPath)}`);
      if (process.env.GEN_GEN_WATCH_DIAGNOSTICS === "1") {
        const elapsedMs = Date.now() - startedAt;
        deps.log(
          `[gen-gen] watch run #${runCount} metrics: ${elapsedMs}ms, changed=${result.changed}, warnings=${result.warnings.length}, watched=${result.watchedFiles.length}`,
        );
      }
      files = result.watchedFiles;
    } catch (error: unknown) {
      deps.error(`[gen-gen] ${messageOf(error)}`);
      files = deps.files?.() ?? [...watchers.keys(), inputPathOf(options)];
    }
    if (!schedule.closed) {
      syncWatchers(files);
    }
  };

  const schedule = createWatchSchedule(generate, deps);

  return {
    run: () => schedule.start(),
    scheduleRun: () => triggerRun(),
    closeWatchers() {
      schedule.close();
      for (const watcher of watchers.values()) {
        watcher.close();
      }
      watchers.clear();
    },
  };
}

export async function runWatchMode(options: CliOptions): Promise<void> {
  const directory = path.dirname(inputPathOf(options));
  if (!fs.existsSync(directory)) {
    throw new Error(`Can't watch ${directory}: it doesn't exist.`);
  }
  const runtime = createWatchModeRuntime(options);

  process.on("SIGINT", () => {
    runtime.closeWatchers();
    process.exit(0);
  });

  process.on("SIGTERM", () => {
    runtime.closeWatchers();
    process.exit(0);
  });

  console.log("[gen-gen] Watching for changes...");
  if (process.env.GEN_GEN_WATCH_DIAGNOSTICS === "1") {
    console.log("[gen-gen] Watch diagnostics enabled.");
  }
  await runtime.run();
  await new Promise(() => {});
}

export async function main(args = process.argv.slice(2)): Promise<void> {
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }

  const options = parseArgs(args);
  if (options.watch) {
    if (options.check || options.dryRun) {
      throw new Error("--watch cannot be combined with --check or --dry-run.");
    }

    await runWatchMode(options);
    return;
  }

  const result = await generateDataFile({
    input: options.input,
    cwd: options.cwd,
    write: !options.dryRun && !options.check,
    failOnWarn: options.failOnWarn,
  });

  for (const warning of result.warnings) {
    console.warn(`[gen-gen] ${warning}`);
  }

  if (options.check) {
    if (result.changed) {
      console.error(`[gen-gen] ${path.relative(process.cwd(), result.inputPath)} is out of date.`);
      process.exitCode = 1;
      return;
    }

    console.log(`[gen-gen] ${path.relative(process.cwd(), result.inputPath)} is up to date.`);
    return;
  }

  if (options.dryRun) {
    console.log(result.content);
    return;
  }

  const verb = result.changed ? "Generated" : "No changes for";
  console.log(`[gen-gen] ${verb} ${path.relative(process.cwd(), result.inputPath)}`);
}
