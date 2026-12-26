import {afterAll, describe, expect, test} from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ts from "typescript";

import {generateDataFile as published} from "gen-gen-published";

import {generateDataFile} from "../src/generator";
import {createWatchGenerator} from "../src/watch-generator";
import {withoutEnds} from "./without-ends";

/**
 * Compares this version with the published 0.2.0 on random input files. Set PARITY_CASES to search
 * further and PARITY_SEED to start somewhere else.
 */
const CASES = Number(process.env.PARITY_CASES ?? 40);
const FIRST_SEED = Number(process.env.PARITY_SEED ?? 1);

type Pick = <T>(values: readonly T[]) => T;

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ["Alpha", "Beta", "Gamma", "Delta", "Épsilon"] as const;
const KEYS = [
  "id", "name", "email", "createdAt", "$ref", "_x", "x1", "\"kebab-case\"", "\"with space\"", "\"1st\"", "42",
  "\"qu\\\"ote\"", "\"new\\nline\"", "\"\"", "naïve", "İstanbul", "ΟΔΟΣ", "\"🎲\"", "\"\uE000\"", "\"\uFF21\"", "constructor",
] as const;
const LEAVES = [
  "string", "number", "boolean", "bigint", "null", "undefined", "any", "unknown", "never", "void", "symbol", "object",
  "{}", "Date", "true", "1", "-2.5", "10n", "\"a\"", "\"it's \\\"q\\\"\"", "`t-${number}`", "() => void", "Color", "Color.Red",
  "Level", "Mixed", "UserId", "Branded<number, \"n\">", "Record<string, number>", "Record<\"a\" | \"b\", string>", "Tree",
  "Partial<Tree>", "Box<string>", "Box<Tree[]>", "readonly string[]", "[number, string]", "[]", "Promise<string>",
  "Map<string, number>", "Set<Date>", "Hidden", "keyof Tree", "Tree[\"label\"]", "{ [key: string]: number }",
] as const;

function typeText(next: () => number, pick: Pick, depth: number): string {
  const roll = next();
  if (depth <= 0 || roll < 0.45) return pick(LEAVES);
  const inner = () => typeText(next, pick, depth - 1);
  if (roll < 0.55) return `(${inner()})[]`;
  if (roll < 0.62) return `(${inner()}) | null`;
  if (roll < 0.68) return `(${inner()}) | undefined`;
  if (roll < 0.74) return `(${inner()}) | (${inner()}) | (${inner()})`;
  if (roll < 0.78) return `(${pick(["\"a\" | \"b\"", "1 | 2 | 3", "true | \"x\"", "false | null", "\"a\" | 1"])})`;
  if (roll < 0.82) return pick(NAMES);
  if (roll < 0.86) return `(${objectText(next, pick, 0)}) & (${objectText(next, pick, 0)})`;
  return objectText(next, pick, depth - 1);
}

function objectText(next: () => number, pick: Pick, depth: number): string {
  const keys = new Set(Array.from({length: Math.floor(next() * 5)}, () => pick(KEYS)));
  const properties = [...keys].map((key) => {
    const comment = next() < 0.06 ? "/** @gen-gen-ignore */ " : "";
    const modifier = next() < 0.1 ? "readonly " : "";
    return `${comment}${modifier}${key}${next() < 0.25 ? "?" : ""}: ${typeText(next, pick, depth)};`;
  });
  return `{ ${properties.join("\n  ")} }`;
}

const PRELUDE = `
export enum Color { Red = "red", Blue = "blue", Quote = "a\\"b" }
export enum Level { Low, Mid = 5, High, Neg = -1 }
export enum Mixed { A = "a", B = 2, C = 1 << 3 }
export type Branded<T, B> = T & { readonly __brand: B };
export type UserId = Branded<string, "UserId">;
export interface Tree { label: string; parent: Tree | null; children: Tree[]; meta?: { depth: number; owner: UserId } }
export interface Box<T> { value: T; next?: Box<T> }
export type Pair<A, B> = { left: A; right: B };
/** @gen-gen-ignore */
export interface Hidden { secret: string }
`;

const RULES = [
  "() => faker.internet.email()", "() => ({ a: 1 })", "() => { return faker.string.uuid(); }", "(f) => f.lorem.word()",
  "faker.person.fullName", "\"literal\"", "function () { return 1; }", "() => { const a = 1; return a; }", "faker[\"word\"].noun",
] as const;
const STRATEGIES = [
  "(ctx) => ctx.propertyName === \"id\" ? () => faker.string.uuid() : undefined",
  "(ctx) => ctx.declaredTypeText === \"Date\" ? \"new Date(0)\" : ctx.aliasTypeText ? (f) => f.word.noun() : undefined",
  "(ctx) => ctx.path.includes(\".\") ? function () { return ctx; } : undefined",
] as const;

function inputFiles(seed: number): {types: string; input: string} {
  const next = random(seed);
  const pick: Pick = (values) => values[Math.floor(next() * values.length)]!;
  const some = <T>(values: readonly T[], chance: number): T[] => values.filter(() => next() < chance);

  const types = NAMES.map((name) =>
    next() < 0.6
      ? `export interface ${name} ${objectText(next, pick, 3)}`
      : `export type ${name} = ${typeText(next, pick, 3)};`,
  );
  const imports = [...some(NAMES, 0.8), "Tree", ...some(["Box", "Color", "Hidden", "Pair", "UserId"], 0.3)];
  const generics = some(["Box<string>", "Pair<Tree, Box<number>>", "Box<Alpha>[]", "Pair<Alpha | Beta, 'x'>", "Tree"], 0.35);
  const lines = [`import type {${imports.join(", ")}} from "./types";`];
  if (next() < 0.5) lines.push("import {faker} from \"@faker-js/faker\";");
  lines.push(`type ConcreteGenerics = [${generics.join(", ")}];`);
  if (next() < 0.25) lines.push(`type IncludeGenerators = [${some([...NAMES, "Tree", "Nope"], 0.5).join(", ")}];`);
  if (next() < 0.25) lines.push(`type ExcludeGenerators = [${some([...NAMES, "GENERATEtree", "Zilch"], 0.3).join(", ")}];`);
  if (next() < 0.6) {
    const keys = some(
      ["id", "naem", "Alpha.id", "Tree.meta.depth", "tree.label", "Date", "UserId", "İSTANBUL", "οδος", "ΟΔΟΣ", "meta. owner", "zzzzzz", "7000001", "string"],
      0.25,
    );
    lines.push(`const FakerOverrides = {\n${keys.map((key) => `  ${JSON.stringify(key)}: ${pick(RULES)},`).join("\n")}\n} as const;`);
  }
  if (next() < 0.35) lines.push(`const FakerStrategy = ${pick(STRATEGIES)};`);
  if (next() < 0.6) {
    lines.push(
      `const GenGenConfig = { deepMerge: ${next() < 0.5}, optionalProperties: "${pick(["omit", "include"])}", indexSignatures: "${pick(["warn", "ignore"])}" } as const;`,
    );
  }
  const newline = next() < 0.15 ? "\r\n" : "\n";
  const tail = pick([
    "\n/**\n * Generated below - DO NOT EDIT\n */\n",
    "\n/**\n * Generated below - DO NOT EDIT\n */\nexport const stale = 1;\n",
    "\n// Generated below - DO NOT EDIT\nstale();",
    "",
    "   \u00a0\ufeff\n\n",
    "\n/** other */ /**/ /** unclosed Generated below - DO NOT EDIT",
  ]);
  return {types: PRELUDE + types.join("\n"), input: (lines.join("\n") + tail).replaceAll("\n", newline)};
}

const dirs: string[] = [];
afterAll(async () => {
  await Promise.all(dirs.map((dir) => fs.rm(dir, {recursive: true, force: true})));
});

/** TypeScript numbers unique symbols with a counter that keeps rising while the process runs. */
const withoutSymbolIds = (text: string): string => text.replace(/(__@\w+)@\d+/g, "$1");

async function outcome(run: typeof generateDataFile, cwd: string) {
  try {
    const result = await run({cwd, write: false});
    return {...result, content: withoutSymbolIds(result.content), warnings: result.warnings.map(withoutSymbolIds)};
  } catch (error) {
    return {threw: error instanceof Error ? error.message : String(error)};
  }
}

/**
 * One difference: 0.2.0 wrote `() => {} as T` for some arrays, which doesn't parse. Adds the
 * parentheses `actual` has around those casts to the published output, and changes nothing else.
 */
function withFixedArrays(published: string, actual: string): string {
  let fixed = "";
  let open = 0;
  for (let i = 0; i < published.length; ) {
    const added = actual[fixed.length];
    if (added === "(" && fixed.endsWith("() => ") && published.startsWith("{} as ", i)) {
      open += 1;
    } else if (added === ")" && published[i] !== ")" && open > 0) {
      open -= 1;
    } else {
      fixed += published[i];
      i += 1;
      continue;
    }
    fixed += added;
  }
  return fixed;
}

/**
 * Another difference: 0.2.0 named types that the input doesn't import by full path. The random files
 * only have `types.ts` to import from.
 */
function withRelativeImports<T extends {content?: string; warnings?: string[]}>(expected: T, cwd: string): T {
  const relative = (text: string): string => text.replaceAll(`import("${cwd}/types")`, 'import("./types")');
  return {
    ...expected,
    ...(expected.content !== undefined && {content: relative(expected.content)}),
    ...(expected.warnings && {warnings: expected.warnings.map(relative)}),
  };
}

/**
 * A third difference: with deep merge, 0.2.0 typed overrides as `Partial<T>`, which rejects nested partial
 * objects. Puts the types `actual` has into the published output: the helper types, one assertion,
 * and the signature of each function. None of it may change the JavaScript.
 */
function withDeepOverrideTypes(published: string, actual: string): string {
  if (!published.includes("\n    return __genGenMergeDeep(base, resolvedOverrides);\n")) {
    return published;
  }
  const types = actual.slice(actual.indexOf("type __GenGenInstanceKey ="), actual.indexOf("function __genGenIsMergeable("));
  const typed = published
    .replace("type GenGenOverrides<T extends object> = Partial<T> | ((helpers: GenGenHelpers<T>) => Partial<T>);\n\n", () => types)
    .replace("\n        : overrides;\n", "\n        : (overrides as Partial<T> | undefined);\n")
    .replace(/^(export type .*CallbackParam = \(helpers: GenGenHelpers<([^]*?)>\) => )Partial<\2>;$/gm, "$1GenGenDeepPartial<$2>;")
    .replace(/^(export function [^(]+\(overrides\?: )Partial</gm, "$1GenGenDeepPartial<");
  expect(javascript(typed)).toBe(javascript(published));
  return typed;
}

/**
 * A fourth difference: 0.2.0 merged instances like plain objects, and gave them nested helpers. Puts
 * the new rule for what merges into the published output, in the three places that decide it.
 */
function withWholeInstances(published: string, actual: string): string {
  const rule = (code: string): string =>
    code.slice(code.indexOf("function __genGenIsMergeable("), code.indexOf("function __genGenMergeDeep<"));
  return published
    .replace("      : T extends Date\n", "      : T extends Date | ReadonlyMap<any, any> | ReadonlySet<any>\n")
    .replace(rule(published), () => rule(actual))
    .replace(
      "if (!__genGenIsMergeable(base) || !__genGenIsMergeable(overrides)) {",
      'if (!__genGenIsMergeable(base) || typeof overrides !== "object" || Array.isArray(overrides) || overrides instanceof Date) {',
    );
}

const javascript = (code: string): string =>
  ts.transpile(code.slice(code.indexOf("export type FakerOverridePaths")), {target: ts.ScriptTarget.ESNext, removeComments: true});

/** Syntax errors in the generated section. The input above it can be broken on purpose. */
function syntaxErrors(content: string): string[] {
  const code = content.slice(content.indexOf("export type FakerOverridePaths"));
  const {diagnostics = []} = ts.transpileModule(code, {reportDiagnostics: true});
  return diagnostics.map(({messageText, start}) => `${JSON.stringify(messageText)} at ${code.slice(start, (start ?? 0) + 60)}`);
}

describe("parity with published 0.2.0", () => {
  // Bun links a dependency on our own package name to this workspace, which would compare it with itself.
  test("the reference is the npm build", async () => {
    const dist = path.dirname(Bun.resolveSync("gen-gen-published", import.meta.dir));
    expect(await fs.readdir(dist)).not.toContain("core.wasm");
  });

  test(`${CASES} random input files`, async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "gen-gen-parity-"));
    dirs.push(cwd);
    // Lives through every edit, and must still write what a new process would.
    const watching = createWatchGenerator(undefined, cwd);
    for (let seed = FIRST_SEED; seed < FIRST_SEED + CASES; seed += 1) {
      const {types, input} = inputFiles(seed);
      await fs.writeFile(path.join(cwd, "types.ts"), types);
      await fs.writeFile(path.join(cwd, "data-gen.ts"), input);
      const expected = withRelativeImports(await outcome(published as typeof generateDataFile, cwd), cwd);
      const actual = await outcome(generateDataFile, cwd);
      let compared = actual;
      if ("content" in expected && "content" in actual) {
        // The other difference: how types that contain themselves end.
        compared = {...actual, ...withoutEnds(expected, actual, types)};
        const typed = withWholeInstances(withDeepOverrideTypes(expected.content, compared.content), compared.content);
        const fixed = withFixedArrays(typed, compared.content);
        if (fixed !== typed) expect({seed, errors: syntaxErrors(actual.content)}).toEqual({seed, errors: []});
        expected.content = fixed;
      }
      expect({seed, ...compared}).toEqual({seed, ...expected});
      // Watch mode also watches `.d.ts` files and imports it couldn't find.
      const same = "watchedFiles" in actual ? {...actual, watchedFiles: expect.arrayContaining(actual.watchedFiles)} : actual;
      expect({seed, ...(await outcome(watching.generate, cwd))}).toEqual({seed, ...same});
    }
  }, 600_000);
});
