import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {spawn, spawnSync, type ChildProcess} from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {createGenGenPlugin} from "../src/vite-plugin.js";

/** Real edits on disk, seen by the real CLI under Node: its `fs.watch` isn't Bun's. */
const packageDir = path.dirname(import.meta.dir);
const INPUT = `import type {User} from "./types";\n\n/**\n * Generated below - DO NOT EDIT\n */\n`;
const user = (...fields: string[]): string => `export interface User { ${fields.map((f) => `${f}: string;`).join(" ")} }\n`;

let cli = "";
const dirs: string[] = [];
const children: ChildProcess[] = [];

beforeAll(async () => {
  // Inside the package, so that Node finds TypeScript.
  await fs.mkdir(path.join(packageDir, ".tmp"), {recursive: true});
  const out = await fs.mkdtemp(path.join(packageDir, ".tmp/cli-"));
  dirs.push(out);
  const built = spawnSync(process.execPath, ["x", "tsc", "-p", "tsconfig.json", "--outDir", out, "--declaration", "false"], {
    cwd: packageDir,
    encoding: "utf8",
  });
  expect(built.stdout + built.stderr).toBe("");
  await fs.copyFile(path.join(packageDir, "src/core.wasm"), path.join(out, "core.wasm"));
  cli = path.join(out, "cli.js");
}, 60_000);

afterEach(() => {
  for (const child of children.splice(0)) child.kill("SIGKILL");
});

afterAll(async () => {
  await Promise.all(dirs.map((dir) => fs.rm(dir, {recursive: true, force: true})));
});

async function project(files: Record<string, string>): Promise<string> {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "gen-gen-watch-"));
  dirs.push(cwd);
  for (const [name, text] of Object.entries(files)) await fs.writeFile(path.join(cwd, name), text);
  return cwd;
}

async function until(what: string, holds: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 8_000;
  while (!(await holds())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await Bun.sleep(25);
  }
}

function watchCli(cwd: string, ...args: string[]) {
  const child = spawn("node", [cli, "--watch", "--cwd", cwd, ...args], {stdio: ["ignore", "pipe", "pipe"]});
  children.push(child);
  const seen = {output: "", exited: false};
  child.stdout.on("data", (chunk) => (seen.output += chunk));
  child.stderr.on("data", (chunk) => (seen.output += chunk));
  child.on("exit", () => (seen.exited = true));
  const generated = (): Promise<string> => fs.readFile(path.join(cwd, "data-gen.ts"), "utf8").catch(() => "");
  return {
    child,
    seen,
    shows: (text: string) => until(`${text} in data-gen.ts. The CLI printed:\n${seen.output}`, async () => (await generated()).includes(text)),
    prints: (text: string) => until(`the CLI to print ${text}`, () => seen.output.includes(text)),
  };
}

/** Lets the watcher settle, so that an edit is seen on its own and not as part of startup. */
const settle = (): Promise<void> => Bun.sleep(400);

async function replace(file: string, text: string): Promise<void> {
  await fs.writeFile(`${file}.tmp`, text);
  await fs.rename(`${file}.tmp`, file);
}

describe("gen-gen --watch", () => {
  test("regenerates when a type file is edited, every time", async () => {
    const cwd = await project({"types.ts": user("a"), "data-gen.ts": INPUT});
    const cli = watchCli(cwd);
    await cli.shows("a: faker");
    for (const field of ["b", "c"]) {
      await settle();
      await fs.writeFile(path.join(cwd, "types.ts"), user(field));
      await cli.shows(`${field}: faker`);
    }
  }, 30_000);

  test("regenerates when an editor saves by replacing the file, every time", async () => {
    const cwd = await project({"types.ts": user("a"), "data-gen.ts": INPUT});
    const cli = watchCli(cwd);
    await cli.shows("a: faker");
    for (const field of ["b", "c", "d"]) {
      await settle();
      await replace(path.join(cwd, "types.ts"), user(field));
      await cli.shows(`${field}: faker`);
    }
  }, 30_000);

  test("waits for the input file when it doesn't exist yet", async () => {
    const cwd = await project({"types.ts": user("a")});
    const cli = watchCli(cwd);
    await cli.prints("ENOENT");
    await settle();
    expect(cli.seen.exited).toBeFalse();
    await fs.writeFile(path.join(cwd, "data-gen.ts"), INPUT);
    await cli.shows("a: faker");
  }, 30_000);

  test("recovers from a failed first run when the type file that caused it is fixed", async () => {
    const cwd = await project({"types.ts": "export type User = string;\n", "data-gen.ts": INPUT});
    const cli = watchCli(cwd, "--fail-on-warn");
    await cli.prints("Generation failed due to warnings");
    await settle();
    expect(cli.seen.exited).toBeFalse();
    await fs.writeFile(path.join(cwd, "types.ts"), user("a"));
    await cli.shows("a: faker");
  }, 30_000);

  test("notices a type file that was missing and comes back", async () => {
    const cwd = await project({"types.ts": user("a"), "data-gen.ts": INPUT});
    const cli = watchCli(cwd);
    await cli.shows("a: faker");
    await settle();
    await fs.rm(path.join(cwd, "types.ts"));
    await settle();
    await fs.writeFile(path.join(cwd, "types.ts"), user("b"));
    await cli.shows("b: faker");
  }, 30_000);

  test("notices an imported file that is created after the first run", async () => {
    const cwd = await project({"data-gen.ts": INPUT});
    const cli = watchCli(cwd);
    await cli.prints("data-gen.ts");
    await settle();
    await fs.writeFile(path.join(cwd, "types.ts"), user("a"));
    await cli.shows("a: faker");
  }, 30_000);

  test("regenerates when a declaration file is edited", async () => {
    const cwd = await project({"types.d.ts": user("a"), "data-gen.ts": INPUT});
    const cli = watchCli(cwd);
    await cli.shows("a: faker");
    await settle();
    await fs.writeFile(path.join(cwd, "types.d.ts"), user("b"));
    await cli.shows("b: faker");
  }, 30_000);

  test("exits with an error when the directory doesn't exist", async () => {
    const cli = watchCli(path.join(os.tmpdir(), "gen-gen-no-such-directory"));
    await cli.prints("it doesn't exist");
    await until("the CLI to exit", () => cli.seen.exited);
    expect(cli.child.exitCode).toBe(1);
  }, 30_000);

  test("stops on SIGTERM", async () => {
    const cwd = await project({"types.ts": user("a"), "data-gen.ts": INPUT});
    const cli = watchCli(cwd);
    await cli.shows("a: faker");
    cli.child.kill("SIGTERM");
    await until("the CLI to exit", () => cli.seen.exited);
  }, 30_000);
});

describe("Vite plugin", () => {
  test("regenerates from type files that are edited, or created after the first run", async () => {
    const cwd = await project({"data-gen.ts": INPUT});
    const types = path.join(cwd, "types.ts");
    const plugin = createGenGenPlugin();
    const listeners: Record<string, (file: string) => unknown> = {};
    plugin.configResolved({root: cwd});
    plugin.configureServer({watcher: {on: (event, listener) => (listeners[event] = listener)}, ws: {send() {}}});
    await plugin.buildStart.call({addWatchFile() {}});

    for (const [event, field] of [["add", "a"], ["change", "b"], ["change", "c"]] as const) {
      await fs.writeFile(types, user(field));
      await listeners[event]!(types);
      expect(await fs.readFile(path.join(cwd, "data-gen.ts"), "utf8")).toContain(`${field}: faker`);
    }
  });
});
