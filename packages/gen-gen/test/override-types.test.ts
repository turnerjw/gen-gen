import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import ts from "typescript";

import {generateDataFile} from "../src/generator.js";

const TYPES = `
export enum Color { Red = "red", Blue = "blue" }
export enum Level { Low, High }
declare const brand: unique symbol;
export type Id = string & { readonly __brand: "Id" };
export type Tagged = { a: string; b: string } & { readonly [brand]: true };
export interface Settings { theme: "dark" | "light"; locale: string }
export interface Profile { name: string; settings: Settings }
export type Point = { x: number; y: number };
export type Shape =
  | { id: string; at: Point; kind: "circle"; radius: number; center: Point; hit: (point: Point) => boolean }
  | { id: string; at: Point; kind: "square"; side: number };
export type Loose = { a: string; both: Point } | { b: string; both: Point | null };
export type Overlap = { a: { c?: string; d?: number } } | { a: { d: "x" }; b: string; d: "x" };
type Count<N extends number, R extends number[] = []> = R["length"] extends N ? R[number] : Count<N, [...R, R["length"]]>;
type Variant<I extends number> = I extends number
  ? { kind: \`v\${I}\`; id: string; at: Point } & { [K in Count<20> as \`field\${K}\`]: string } & { [K in I as \`only\${K}\`]: Point }
  : never;
export type Wide = Variant<Count<100>>;
export interface Tree { label: string; info: Point; next: Tree; parent: Tree | null; children: Tree[] }
export interface Category { name: string; at: Point; parent: Category | null; children: Category[]; owner: Person }
export interface Person { name: string; home: { at: Point; label: string }; team: Team }
export interface Team { name: string; at: Point; lead: Person | null; members: Person[]; top?: Category }
export type Expr = { op: "value"; value: number; at: Point } | { op: "add"; left: Expr; right: Expr; at: Point };
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export interface Growing<T> { value: T; label: string; next: Growing<Growing<T>> }
export interface Page<T> { data: T; meta: { page: number; total: number } }
export class Secret { #key = 1; a = 1; b = 2; }
export class Hidden { private key = 1; a = 1; b = 2; }

export interface Everything {
  profile: Profile;
  optional?: Profile;
  nullable: Profile | null;
  maybe: Profile | undefined;
  mixed: string | Profile;
  arrayOr: Profile | Profile[];
  shape: Shape;
  loose: Loose;
  /** @gen-gen-ignore */ overlap: Overlap;
  /** @gen-gen-ignore */ wide: Wide;
  tree: Tree;
  category: Category;
  expr: Expr;
  /** @gen-gen-ignore */ json: Json;
  /** @gen-gen-ignore */ growing: Growing<string>;
  page: Page<Profile>;
  id: Id;
  ids: { first: Id; second: Id };
  tagged: Tagged;
  color: Color;
  paint: { color: Color; level: Level; both: Color | Level };
  any: any;
  unknown: unknown;
  inside: { any: any; unknown: unknown; never: never; other: string };
  /** @gen-gen-ignore */ object: object;
  empty: {};
  scores: Record<string, number>;
  profiles: Record<string, Profile>;
  pair: Record<"left" | "right", Point>;
  open: { id: string; other: string; point: Point; [key: string]: unknown };
  data: { [key: \`data-\${string}\`]: string; id: string; other: string };
  readonly frozen: { readonly a: string; readonly list: readonly string[] };
  list: Point[];
  /** @gen-gen-ignore */ tuple: [string, number];
  /** @gen-gen-ignore */ handler: (event: string) => void;
  handlers: { click: (event: string) => void; key: (event: string) => void };
  /** @gen-gen-ignore */ create: new () => Secret;
  /** @gen-gen-ignore */ statics: typeof Secret;
  date: Date;
  /** @gen-gen-ignore */ map: Map<string, number>;
  /** @gen-gen-ignore */ set: ReadonlySet<string>;
  /** @gen-gen-ignore */ bytes: Uint8Array;
  /** @gen-gen-ignore */ promise: Promise<string>;
  /** @gen-gen-ignore */ pattern: RegExp;
  /** @gen-gen-ignore */ error: Error;
  /** @gen-gen-ignore */ url: URL;
  /** @gen-gen-ignore */ blob: Blob;
  /** @gen-gen-ignore */ element: HTMLElement;
  /** @gen-gen-ignore */ secret: Secret;
  /** @gen-gen-ignore */ hidden: Hidden;
  message: { name: string; message: string; email: string };
}
`;

const HEADER = `import type { Everything, Hidden, Loose, Point, Profile, Secret, Settings, Shape, Tree } from "./types";
import { Color, Level } from "./types";
`;
// Generated files write `undefined` for optional properties, which exactOptionalPropertyTypes rejects.
const INPUT = (deepMerge: boolean) => `import type { Category, Everything, Person, Profile, Team, Tree } from "./types";
import { type Page, Color, Level } from "./types";
type ConcreteGenerics = [Page<Profile>];
const GenGenConfig = { deepMerge: ${deepMerge}, optionalProperties: "omit" } as const;

/**
 * Generated below - DO NOT EDIT
 */
`;

const USAGE_HEADER = `${HEADER}import { generateCategory, generateEverything, generatePerson, generateProfile, generateProfilePage, generateTree } from "./data-gen";
declare const settings: Settings, profile: Profile, point: Point, shape: Shape, loose: Loose, secret: Secret, hidden: Hidden, tree: Tree;
declare const everything: Everything, partial: Partial<Everything>, partialProfile: Partial<Profile>;
declare const foo: { foo: number }, five: number, words: string[], run: () => number, day: Date, element: HTMLElement;
`;

/** Calls that deep merge gives a whole value for, every time. */
const WORKS = [
  `generateEverything({ profile: { settings: { theme: "dark" } } })`,
  `generateEverything({ profile: { name: "Ada" }, page: { data: { settings: { locale: "nb" } }, meta: { page: 1 } } })`,
  `generateEverything({ profile: {} })`,
  `generateProfile({ settings: { theme: "dark" } })`,
  `generateProfilePage({ data: { settings: { theme: "dark" } } })`,
  // Fields that every variant has.
  `generateEverything({ shape: { id: "a", at: { x: 1 } } })`,
  `generateEverything({ expr: { at: { x: 1 } } })`,
  `generateEverything({ wide: { at: { x: 1 }, field7: "a" } })`,
  `generateEverything({ tree: { info: { x: 1 }, next: { next: { info: { y: 2 } } } } })`,
  `generateEverything({ category: { at: { x: 1 }, owner: { team: { at: { y: 1 } } } } })`,
  `generateCategory({ owner: { home: { label: "a" }, team: { name: "b", at: { x: 1 } } } })`,
  `generateCategory({ parent: generateCategory({ at: { x: 1 } }), children: [generateCategory({ owner: { name: "a" } })] })`,
  `generateCategory(({ generateOwner }) => ({ owner: generateOwner(({ generateTeam }) => ({ team: generateTeam({ at: { x: 1 } }) })) }))`,
  `generatePerson({ team: { at: { x: 1 } } })`,
  `generateTree({ next: { next: { info: { x: 1 } } } })`,
  `generateEverything({ growing: { next: { next: { next: { label: "deep" } } } } })`,
  `generateEverything({ tagged: { a: "a" }, frozen: { a: "a" }, pair: { left: { x: 1 } } })`,
  `generateEverything({ ids: { first: "a" as Everything["id"] }, paint: { color: Color.Red } })`,
  `generateEverything({ open: { id: "a", point: { x: 1 }, extra: 1 } })`,
  `generateEverything({ data: { id: "a", "data-x": "b" } })`,
  `generateEverything({ inside: { any: { whatever: 1 }, unknown: 2 }, any: 1, unknown: 2 })`,
  `generateEverything({ handlers: { click: (event) => event.trim() }, message: { email: "a@b.c" } })`,
  // Callbacks and helpers.
  `generateEverything(() => ({ profile: { settings: { theme: "dark" } } }))`,
  `generateEverything(({ generateProfile }) => ({ profile: generateProfile({ settings: { theme: "dark" } }) }))`,
  `generateEverything(({ generateTree }) => ({ tree: generateTree(() => ({ info: { x: 1 } })) }))`,
  `generateEverything(({ generatePage }) => ({ page: generatePage(({ generateData }) => ({ data: generateData({ settings: { theme: "dark" } }) })) }))`,
  `generateEverything(({ generateListItem, generateListItems }) => ({ list: [generateListItem({ x: 1 }), ...generateListItems(2, { y: 1 })] }))`,
];

/** Calls that 0.2.0's types accept. */
const COMPILED_BEFORE = [
  `generateEverything()`,
  `generateEverything(undefined)`,
  `generateEverything({})`,
  `generateEverything(everything)`,
  `generateEverything(partial)`,
  `generateEverything({ ...partial, any: 1 })`,
  `generateEverything(() => partial)`,
  `generateEverything((() => partial) as (helpers: unknown) => Partial<Everything>)`,
  `generateProfile(partialProfile)`,
  `generateEverything(({ generateProfile }) => ({ profile: generateProfile(partialProfile) }))`,
  `generateEverything(({ generateShape }) => ({ shape: generateShape({ radius: 1 }) }))`,
  `generateEverything({ profile, optional: profile, nullable: null, maybe: undefined, mixed: "a", arrayOr: [profile] })`,
  `generateEverything({ nullable: { name: "Ada", settings }, mixed: { name: "Ada", settings }, arrayOr: profile })`,
  `generateEverything({ shape, loose, tree, json: [{ a: [null, 1] }], id: "a" as Everything["id"] })`,
  `generateEverything({ shape: { id: "a", at: point, kind: "circle", radius: 1, center: point, hit: (at) => at.x > 0 } })`,
  `generateEverything({ shape: { id: "a", at: point, kind: "square", side: 1 }, loose: { a: "a", both: point } })`,
  `generateEverything({ overlap: { a: { d: 1 }, d: "x" } })`,
  `generateEverything({ color: Color.Blue, paint: { color: Color.Red, level: Level.Low, both: Level.High } })`,
  `generateEverything({ object: [], empty: 1, scores: { a: 1 }, profiles: { a: profile }, list: [point], tuple: ["a", 1] })`,
  `generateEverything({ handler: (event) => { event.trim(); }, date: new Date(), map: new Map(), set: new Set(["a"]) })`,
  `generateEverything({ bytes: new Uint8Array(), promise: Promise.resolve("a"), pattern: /a/, error: new Error("a") })`,
  `generateEverything({ url: new URL("a:b"), blob: new Blob(), element, secret, hidden })`,
  // Generated as objects with the fields of these types, so they have helpers.
  `generateEverything(({ generateUrl, generateBlob }) => ({ url: generateUrl({ href: "a:b" }), blob: generateBlob({ size: 1 }) }))`,
  `generateEverything(({ generateError, generateSecret }) => ({ error: generateError({ message: "a" }), secret: generateSecret({ a: 1 }) }))`,
];

/** Wrong names, wrong types, and partial values where the merge has nothing to fill the rest from. */
const WRONG = [
  `generateEverything({ profil: {} })`,
  `generateEverything({ profile: { nam: "Ada" } })`,
  `generateEverything({ profile: { settings: { thme: "dark" } } })`,
  `generateEverything({ profile: { settings: { theme: "blue" } } })`,
  `generateEverything({ profile: { settings: 1 } })`,
  `generateEverything({ profile: null })`,
  `generateEverything({ profile: { settings: null } })`,
  `generateEverything(() => ({ profile: { settings: { theme: "blue" } } }))`,
  `generateEverything(() => ({ profile: { settings: { thme: "dark" } } }))`,
  `generateEverything(({ generateProfile }) => ({ profile: generateProfile({ settings: { thme: "dark" } }) }))`,
  `generateEverything(({ generateListItem }) => ({ list: [generateListItem({ z: 1 })] }))`,
  `generateProfilePage({ data: { settings: { theme: 1 } } })`,
  // Values from variables get no check for unknown names, only for names in common.
  ...["foo", "five", "words", "run", "day"].flatMap((value) => [
    `generateEverything({ profile: ${value} })`,
    `generateEverything({ profile: { settings: ${value} } })`,
    `generateEverything({ shape: ${value} })`,
  ]),
  // Sometimes there is no object to merge into.
  `generateEverything({ optional: { name: "Ada" } })`,
  `generateEverything({ nullable: { name: "Ada" } })`,
  `generateEverything({ maybe: { name: "Ada" } })`,
  `generateEverything({ mixed: { name: "Ada" } })`,
  `generateEverything({ arrayOr: { name: "Ada" } })`,
  // Another variant may have been picked.
  `generateEverything({ shape: { kind: "circle" } })`,
  `generateEverything({ shape: { radius: 1 } })`,
  `generateEverything({ shape: { id: "a", radius: 1 } })`,
  `generateEverything({ shape: { id: "a", center: { x: 1 } } })`,
  `generateEverything({ shape: { id: "a", at: point, kind: "circle", radius: 1, center: { x: 1 }, hit: () => true } })`,
  `generateEverything({ shape: { id: "a", at: point, kind: "square", side: 1, radius: 1 } })`,
  `generateEverything({ shape: { at: { x: "1" } } })`,
  `generateEverything({ loose: { both: { x: 1 } } })`,
  `generateEverything({ expr: { op: "value" } })`,
  `generateEverything({ wide: { kind: "v7" } })`,
  `generateEverything({ wide: { only7: point } })`,
  `generateEverything({ tree: { next: { next: { info: { x: "1" } } } } })`,
  `generateEverything({ tree: { next: { next: { inf: {} } } } })`,
  `generateEverything({ tree: { parent: { label: "a" } } })`,
  `generateEverything({ category: { owner: { team: { at: { z: 1 } } } } })`,
  `generateCategory({ parent: { name: "a" } })`,
  `generateCategory({ children: [{ name: "a" }] })`,
  `generateCategory({ owner: { team: { lead: { name: "a" } } } })`,
  `generateCategory({ owner: { team: { top: { name: "a" } } } })`,
  `generateCategory({ owner: { team: { name: 1 } } })`,
  `generatePerson({ team: { mebers: [] } })`,
  `generateEverything({ growing: { next: { next: { label: 1 } } } })`,
  `generateEverything({ id: "a" })`,
  `generateEverything({ id: { length: 1 } })`,
  `generateEverything({ ids: { first: "a" } })`,
  `generateEverything({ color: "red" })`,
  `generateEverything({ paint: { color: "red" } })`,
  `generateEverything({ paint: { both: "blue" } })`,
  `generateEverything({ inside: { never: 1 } })`,
  `generateEverything({ json: { a: undefined } })`,
  `generateEverything({ object: 1 })`,
  `generateEverything({ empty: null })`,
  `generateEverything({ scores: { a: "1" } })`,
  `generateEverything({ scores: { a: undefined } })`,
  `generateEverything({ profiles: { a: { name: "Ada" } } })`,
  `generateEverything({ pair: { middle: point } })`,
  `generateEverything({ open: { id: 1 } })`,
  `generateEverything({ data: { "data-x": 1 } })`,
  `generateEverything({ data: { other1: "a" } })`,
  // Everything else replaces the generated value.
  `generateEverything({ list: [{ x: 1 }] })`,
  `generateEverything({ tuple: ["a"] })`,
  `generateEverything({ frozen: { list: [1] } })`,
  `generateEverything({ handler: {} })`,
  `generateEverything({ handlers: { click: 1 } })`,
  `generateEverything({ create: {} })`,
  `generateEverything({ statics: {} })`,
  `generateEverything({ date: {} })`,
  `generateEverything({ map: { size: 1 } })`,
  `generateEverything({ set: { size: 1 } })`,
  `generateEverything({ bytes: { length: 1 } })`,
  `generateEverything({ promise: {} })`,
  `generateEverything({ pattern: { source: "a" } })`,
  `generateEverything({ error: { message: "a" } })`,
  `generateEverything({ url: { href: "a:b" } })`,
  `generateEverything({ blob: { size: 1 } })`,
  `generateEverything({ element: { id: "a" } })`,
  `generateEverything({ secret: { a: 1 } })`,
  `generateEverything({ hidden: { a: 1 } })`,
  // Values that no helper can start from.
  `generateEverything(({ generateDate }) => ({}))`,
  `generateEverything(({ generateMap }) => ({}))`,
  `generateEverything(({ generateSet }) => ({}))`,
];

const MODES = {
  strict: {},
  "strict, exactOptionalPropertyTypes": {exactOptionalPropertyTypes: true},
} satisfies Record<string, ts.CompilerOptions>;

let root: string;
const dirOf = (name: string): string => path.join(root, name);

async function write(name: string, deepMerge: boolean): Promise<void> {
  await fs.mkdir(dirOf(name));
  await fs.writeFile(path.join(dirOf(name), "types.ts"), TYPES);
  await fs.writeFile(path.join(dirOf(name), "data-gen.ts"), INPUT(deepMerge));
  await generateDataFile({cwd: dirOf(name)});
}

beforeAll(async () => {
  await fs.mkdir(path.join(process.cwd(), ".tmp"), {recursive: true});
  root = await fs.mkdtemp(path.join(process.cwd(), ".tmp", "override-types-"));
  await write("deep", true);
  await write("shallow", false);
}, 60_000);
afterAll(() => fs.rm(root, {recursive: true, force: true}));

/** The calls that have type errors, with their messages. Any error elsewhere fails the test. */
async function rejected(name: string, calls: string[], options: ts.CompilerOptions): Promise<Map<string, string>> {
  const file = path.join(dirOf(name), "usage.ts");
  await fs.writeFile(file, `${USAGE_HEADER}${calls.map((call) => `${call};`).join("\n")}\n`);
  const program = ts.createProgram([file], {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts"],
    types: [],
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    ...options,
  });
  const first = USAGE_HEADER.split("\n").length - 1;
  const errors = new Map<string, string>();
  for (const {file: source, start = 0, code, messageText} of ts.getPreEmitDiagnostics(program)) {
    const text = `TS${code}: ${ts.flattenDiagnosticMessageText(messageText, "\n")}`;
    const call = source?.fileName === file ? calls[source.getLineAndCharacterOfPosition(start).line - first] : undefined;
    // Unknown names, and types that are too deep or too complex.
    if (call === undefined || [2304, 2321, 2589, 2590].includes(code)) {
      throw new Error(`${source?.fileName}: ${text}`);
    }
    errors.set(call, text);
  }
  return errors;
}

describe("the types of overrides", () => {
  for (const [mode, options] of Object.entries(MODES)) {
    test(`accept what a deep merge supports (${mode})`, async () => {
      expect(Object.fromEntries(await rejected("deep", WORKS, options))).toEqual({});
    }, 30_000);

    test(`accept what 0.2.0 accepted (${mode})`, async () => {
      expect(Object.fromEntries(await rejected("deep", COMPILED_BEFORE, options))).toEqual({});
      expect(Object.fromEntries(await rejected("shallow", COMPILED_BEFORE, options))).toEqual({});
    }, 30_000);

    test(`reject wrong names, wrong types and values that would stay incomplete (${mode})`, async () => {
      const errors = await rejected("deep", WRONG, options);
      expect(WRONG.filter((call) => !errors.has(call))).toEqual([]);
    }, 30_000);

    test(`stay strict without deep merge (${mode})`, async () => {
      const nested = WORKS.slice(0, 2);
      const errors = await rejected("shallow", [...WRONG, ...nested], options);
      expect([...WRONG, ...nested].filter((call) => !errors.has(call))).toEqual([]);
    }, 30_000);
  }

  test("a mistake is reported at the field that has it", async () => {
    const calls = [WRONG[2]!, WRONG[3]!];
    const errors = await rejected("deep", calls, {});
    expect(errors.get(calls[0]!)).toContain("Did you mean to write 'theme'?");
    expect(errors.get(calls[1]!)).toStartWith(`TS2322: Type '"blue"' is not assignable to type '"dark" | "light"`);
  }, 30_000);

  test("editors complete nested names and values", async () => {
    const complete = (call: string): string[] => {
      const file = path.join(dirOf("deep"), "completions.ts");
      const position = `${USAGE_HEADER}${call}`.indexOf("▮");
      const text = `${USAGE_HEADER}${call}`.replace("▮", "");
      const service = ts.createLanguageService({
        getCompilationSettings: () => ({strict: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, types: []}),
        getScriptFileNames: () => [file],
        getScriptVersion: () => "1",
        getScriptSnapshot: (name) => {
          const content = name === file ? text : ts.sys.readFile(name);
          return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content);
        },
        getCurrentDirectory: () => dirOf("deep"),
        getDefaultLibFileName: ts.getDefaultLibFilePath,
        fileExists: ts.sys.fileExists,
        readFile: ts.sys.readFile,
      });
      const names = service.getCompletionsAtPosition(file, position, {})?.entries.map(({name}) => name) ?? [];
      service.dispose();
      return names.sort();
    };
    expect(complete("generateEverything({ profile: { ▮ } })")).toEqual(["name", "settings"]);
    expect(complete("generateEverything({ profile: { settings: { ▮ } } })")).toEqual(["locale", "theme"]);
    expect(complete(`generateEverything({ profile: { settings: { theme: "▮" } } })`)).toEqual(["dark", "light"]);
    expect(complete("generateEverything(() => ({ page: { meta: { ▮ } } }))")).toEqual(["page", "total"]);
    expect(complete("generateEverything({ shape: { at: { ▮ } } })")).toEqual(["x", "y"]);
    expect(complete("generateEverything({ tree: { next: { next: { ▮ } } } })")).toEqual(["children", "info", "label", "next", "parent"]);
  }, 30_000);
});

test("overrides that type-check give whole values", async () => {
  const {generateCategory, generateEverything} = await import(pathToFileURL(path.join(dirOf("deep"), "data-gen.ts")).href);
  const string = expect.any(String);
  const number = expect.any(Number);
  for (let run = 0; run < 200; run += 1) {
    const {profile, shape, pair} = generateEverything({
      profile: {settings: {theme: "dark"}},
      shape: {id: "a", at: {x: 1}},
      pair: {left: {x: 1}},
    });
    expect(profile).toEqual({name: string, settings: {theme: "dark", locale: string}});
    expect(shape).toMatchObject({id: "a", at: {x: 1, y: number}});
    expect(shape[shape.kind === "circle" ? "radius" : "side"]).toEqual(number);
    expect(pair).toEqual({left: {x: 1, y: number}, right: {x: number, y: number}});

    const category = generateCategory({
      owner: {home: {label: "a"}, team: {at: {x: 1}}},
      children: [generateCategory({owner: {team: {name: "b"}}})],
    });
    const team = {name: string, at: {x: 1, y: number}, members: expect.any(Array)};
    expect(category.owner).toMatchObject({name: string, home: {label: "a", at: {x: number, y: number}}, team});
    expect(category.children[0].owner.team).toMatchObject({...team, name: "b", at: {x: number, y: number}});
  }
}, 30_000);
