import {afterAll, describe, expect, test} from "bun:test";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import ts from "typescript";

import {generateDataFile} from "../src/generator";

const RUNS = 60;
/** Random sets of types. Set COLLECTION_CASES to search further and COLLECTION_SEED to start somewhere else. */
const CASES = Number(process.env.COLLECTION_CASES ?? 60);
const FIRST_SEED = Number(process.env.COLLECTION_SEED ?? 1);

type Generators = Record<string, (overrides?: unknown) => any>;

const dirs: string[] = [];
afterAll(async () => {
  await Promise.all(dirs.map((dir) => fs.rm(dir, {recursive: true, force: true})));
});

/** Generates functions for `imports`, and returns them with the generated section. */
async function build(types: string, imports: string, lines = "") {
  const root = path.join(process.cwd(), ".tmp");
  await fs.mkdir(root, {recursive: true});
  const cwd = await fs.mkdtemp(path.join(root, "gen-gen-collections-"));
  dirs.push(cwd);
  await fs.writeFile(path.join(cwd, "types.ts"), types);
  const file = path.join(cwd, "data-gen.ts");
  await fs.writeFile(
    file,
    `import type {${imports}} from "./types";\nimport {faker} from "@faker-js/faker";\n${lines}\n/**\n * Generated below - DO NOT EDIT\n */\n`,
  );
  const {content, warnings} = await generateDataFile({cwd});
  const again = await generateDataFile({cwd, write: false});
  expect(again.changed).toBe(false);
  const functions = (await import(pathToFileURL(file).href)) as Generators;
  return {code: content.slice(content.indexOf("DO NOT EDIT")), file, functions, warnings};
}

function typeErrors(files: string[], options: ts.CompilerOptions = {}): string[] {
  const program = ts.createProgram(files, {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    ...options,
  });
  return ts.getPreEmitDiagnostics(program).map(({file, start, messageText}) => {
    const line = file && start !== undefined ? file.text.slice(start, start + 80).split("\n")[0] : "";
    return `${file ? path.relative(process.cwd(), file.fileName) : ""}: ${ts.flattenDiagnosticMessageText(messageText, " ")} at ${line}`;
  });
}

const times = <T>(make: () => T): T[] => Array.from({length: RUNS}, make);

const INT = "faker.number.int({ min: 1, max: 1000 })";
const WORD = "faker.word.noun()";
const LENGTH = "{ length: faker.number.int({ min: 1, max: 3 }) }";

describe("tuples", () => {
  test("have one value for each element, in order", async () => {
    const {code, file, functions} = await build(
      `export interface User { id: string }
export type Pair<A, B> = readonly [first: A, second: B];
export interface Doc {
  plain: [number, string];
  empty: [];
  nested: [[number, string], []];
  objects: [{ a: string }, User];
  labels: readonly [x: number, y?: string];
  generic: Pair<User[], "a" | 1>;
  list: [number, string][];
  either: [number, "x"] | ["y", string] | string;
  maybe?: [number, Date] | null;
}`,
      "Doc, User",
    );
    expect(code).toContain(`plain: [${INT}, ${WORD}],`);
    expect(code).toContain("empty: [],");
    expect(code).toContain(`nested: [[${INT}, ${WORD}], []],`);
    expect(code).toContain(`labels: [${INT}, ${WORD}],`);
    expect(code).toContain(`list: Array.from(${LENGTH}, () => [${INT}, ${WORD}]),`);
    for (const doc of times(() => functions.generateDoc!())) {
      expect(doc.plain).toEqual([expect.any(Number), expect.any(String)]);
      expect(doc.empty).toEqual([]);
      expect(doc.nested).toEqual([[expect.any(Number), expect.any(String)], []]);
      expect(doc.objects).toEqual([{a: expect.any(String)}, {id: expect.any(String)}]);
      expect(doc.generic[0][0]).toEqual({id: expect.any(String)});
    }
    expect(typeErrors([file])).toEqual([]);
  });

  test("have a value for optional elements and rest elements, which exactOptionalPropertyTypes accepts", async () => {
    const types = `export enum Color { Red = "red", Blue = "blue" }
export type Status = "on" | "off";
export interface Doc {
  optional: [string, number?, (boolean | null)?];
  color: [Color?];
  toggle: [Status?];
  nothing: [null?];
  end: [string, ...number[]];
  start: [...{ kind: "a" }[], Date];
  middle: [string, ...[number, "x"][], boolean];
  all: [string, number?, ...Status[]];
}`;
    const {file, functions} = await build(types, "Doc, Status", 'const FakerOverrides = {Status: () => "on" as const};');
    for (const doc of times(() => functions.generateDoc!())) {
      expect(doc).toEqual({
        optional: [expect.any(String), expect.any(Number), expect.any(Boolean)],
        color: [expect.stringMatching(/red|blue/)],
        toggle: ["on"],
        nothing: [null],
        end: [expect.any(String), expect.any(Number)],
        start: [{kind: "a"}, expect.any(Date)],
        middle: [expect.any(String), [expect.any(Number), "x"], expect.any(Boolean)],
        all: [expect.any(String), expect.any(Number), "on"],
      });
    }
    expect(typeErrors([file])).toEqual([]);
    expect(typeErrors([file], {exactOptionalPropertyTypes: true})).toEqual([]);

    const omitted = await build(types, "Doc", 'const GenGenConfig = { optionalProperties: "omit" } as const;');
    expect(omitted.functions.generateDoc!()).toMatchObject({
      optional: [expect.any(String)],
      color: [],
      end: [expect.any(String), expect.any(Number)],
      all: [expect.any(String)],
    });
    expect(typeErrors([omitted.file], {exactOptionalPropertyTypes: true})).toEqual([]);
  });

  test("are cast to a type that exactOptionalPropertyTypes accepts", async () => {
    const {code, file} = await build(
      `export enum Level { Low, High }
export interface Doc { either: Level | [("b" | 2)?, string?]; named: Level | [size?: number, unit?: () => string]; own: Level | [(number | undefined)?] }`,
      "Doc",
    );
    expect(code).toContain('as import("./types").Level | [size?: number, unit?: (() => string)],');
    expect(typeErrors([file])).toEqual([]);
    expect(typeErrors([file], {exactOptionalPropertyTypes: true})).toEqual([]);
  });

  test("give helpers and overrides for the first object in them", async () => {
    const {code, file, functions} = await build(
      "export interface Order { total: number; note: string }\nexport interface Doc { entry: [string, Order]; name: string }",
      "Doc",
      `export const make = () => generateDoc(({ generateEntryItem }) => ({ entry: ["key", generateEntryItem({ note: "n" })] }));`,
    );
    expect(functions.make!().entry).toEqual(["key", {total: expect.any(Number), note: "n"}]);
    expect(functions.generateDoc!({entry: ["a", {total: 1, note: "b"}]}).entry).toEqual(["a", {total: 1, note: "b"}]);
    expect(code).toContain('| "Doc.entry.note"');
    expect(typeErrors([file])).toEqual([]);
  });
});

describe("Maps and Sets", () => {
  test("are real ones with 1 to 3 entries", async () => {
    const {code, file, functions} = await build(
      `export enum Color { Red = "red", Blue = "blue" }
export enum Level { Low, High }
export type Id = string & { readonly __brand: "Id" };
export interface User { id: Id; name: string }
interface Hidden { kind: "hidden"; ids: Set<Id> }
export interface Doc {
  counts: Map<string, number>;
  users: ReadonlyMap<Id, User>;
  tags: Set<string>;
  frozen: ReadonlySet<Color>;
  levels: Map<Level, "a" | "b" | 1>;
  literal: Map<"x", { kind: "k" }>;
  hidden: Map<string, Hidden>;
  nested: Map<string, Map<Color, Set<[number, "z"]>>>;
  list: Map<string, User>[];
  objects: Map<User, User[]>;
  maybe: Map<string, Date> | null;
  optional?: Set<boolean>;
  either: Map<"x", { kind: "k" }> | Map<1, ["x", 2]> | Set<"x"> | Set<[1, "y"]> | string;
  deep: { map: Set<1> } | { map: Set<["a"]>; other: Map<string, []> };
  any: Map<any, unknown>;
}`,
      "Doc, User",
    );
    expect(code).toContain(`counts: new Map(Array.from(${LENGTH}, () => [${WORD}, ${INT}])),`);
    expect(code).toContain(`tags: new Set(Array.from(${LENGTH}, () => ${WORD})),`);
    const docs = times(() => functions.generateDoc!());
    for (const doc of docs) {
      expect(doc.counts).toBeInstanceOf(Map);
      for (const [key, value] of doc.counts) expect([typeof key, typeof value]).toEqual(["string", "number"]);
      expect(doc.counts.size).toBeGreaterThan(0);
      expect(doc.counts.size).toBeLessThan(4);
      expect([...doc.users.values()][0]).toEqual({id: expect.any(String), name: expect.any(String)});
      expect(doc.tags).toBeInstanceOf(Set);
      expect([...doc.nested.values()][0]).toBeInstanceOf(Map);
      expect([...doc.objects][0]).toEqual([{id: expect.any(String), name: expect.any(String)}, expect.any(Array)]);
    }
    expect(new Set(docs.map(({tags}) => tags.size)).size).toBeGreaterThan(1);
    expect(typeErrors([file])).toEqual([]);
  });

  test("have no function of their own, like arrays", async () => {
    const {code, functions, warnings} = await build(
      `export interface User { name: string }
export type Users = Map<string, User>;
export type Names = Set<string>;
export type When = Date;
export interface Doc { users: Users; when: When }`,
      "Users, Names, When, Doc",
      "type ConcreteGenerics = [Map<string, number>];",
    );
    expect(warnings).toEqual([
      ...["Users", "Names", "When"].map((name) => `Skipped imported type "${name}": only object types are supported for generators.`),
      'Skipped ConcreteGenerics entry "Map<string, number>": only object types are supported for generators.',
    ]);
    expect(code).toContain("when: faker.date.recent(),");
    expect(functions.generateDoc!().users).toBeInstanceOf(Map);
  });

  for (const deepMerge of [true, false]) {
    test(`stay real next to overrides, which replace them, with deepMerge: ${deepMerge}`, async () => {
      const {code, file, functions, warnings} = await build(
        `export interface User { name: string; tags: Tags; seen: Set<Date> }
export type Tags = Map<string, number>;
export interface Team { lead: User; tags: Tags; ids: ReadonlySet<string>; pair: [Tags, User]; either: Tags | string[] }`,
        "User, Tags, Team",
        `const GenGenConfig = { deepMerge: ${deepMerge} } as const;
export const tags = new Map([["mine", 1]]);
export const replaced = () => generateTeam({ tags, ids: new Set(["mine"]), either: tags, pair: [tags, generateUser({ tags })] });
export const helped = () => generateTeam(({ generateLead }) => ({ lead: generateLead({ tags }) }));`,
      );
      expect(warnings).toEqual(['Skipped imported type "Tags": only object types are supported for generators.']);
      expect(code).not.toContain("generateTags");
      const {tags} = functions as unknown as {tags: Map<string, number>};
      for (const team of times(() => functions.replaced!())) {
        for (const value of [team.tags, team.either, team.pair[0], team.pair[1].tags]) expect(value).toBe(tags);
        expect(team.ids).toEqual(new Set(["mine"]));
        expect(team.lead.tags).toBeInstanceOf(Map);
        expect(team.lead.seen).toBeInstanceOf(Set);
        expect([...team.lead.seen][0]).toBeInstanceOf(Date);
      }
      for (const team of times(() => functions.helped!())) {
        expect(team.lead.tags).toBe(tags);
        expect(team.lead.seen.size).toBeGreaterThan(0);
        expect(team.tags.size).toBeGreaterThan(0);
      }
      const nested = functions.generateTeam!({lead: {tags}}).lead;
      expect(nested.tags).toBe(tags);
      expect(nested.seen instanceof Set).toBe(deepMerge);
      expect(typeErrors([file])).toEqual([]);
    });
  }

  test("a user's own type called Map, Set or Date is an object", async () => {
    const {file, functions, warnings} = await build(
      `export interface Map<K, V> { key: K; value: V }
export interface Set { size: number }
export interface Date { day: number }
export interface Doc { map: Map<string, number>; set: Set; date: Date }`,
      "Doc, Set, Date",
    );
    expect(warnings).toEqual([]);
    expect(functions.generateDoc!()).toEqual({
      map: {key: expect.any(String), value: expect.any(Number)},
      set: {size: expect.any(Number)},
      date: {day: expect.any(Number)},
    });
    expect(typeErrors([file])).toEqual([]);
  });
});

describe("overrides, strategies and @gen-gen-ignore", () => {
  const types = `export type Id = string & { readonly __brand: "Id" };
export interface User {
  id: Id; email: string; at: Date;
  /** @gen-gen-ignore */ secret: { a: string };
}
export interface Doc {
  pair: [Id, User];
  map: Map<Id, User>;
  set: Set<User>;
  replaced: Map<string, User>;
  /** @gen-gen-ignore */ ignored: Map<string, User>;
  /** @gen-gen-ignore */ skipped: [string, number];
}`;

  test("reach elements, keys and values by the path of the property, as in arrays", async () => {
    const {code, file, functions, warnings} = await build(
      types,
      "Doc, Id",
      `const FakerOverrides = {
  Id: () => "id" as Id,
  "Doc.pair.email": () => "pair@x",
  "map.email": () => "map@x",
  Date: () => new Date(0),
  "Doc.replaced": () => new Map(),
};`,
    );
    const doc = functions.generateDoc!();
    expect(doc.pair[0]).toBe("id");
    expect(doc.pair[1]).toMatchObject({id: "id", email: "pair@x", at: new Date(0), secret: {}});
    expect([...doc.map]).toEqual([["id", {id: "id", email: "map@x", at: new Date(0), secret: {}}]]);
    expect(doc.replaced.size).toBe(0);
    expect([doc.ignored, doc.skipped]).toEqual([{}, undefined]);
    expect(warnings).toEqual(['Skipped imported type "Id": only object types are supported for generators.']);
    for (const at of ["pair", "map", "set"]) expect(code).toContain(`| "Doc.${at}.email"`);
    expect(code).not.toContain('"Doc.replaced.email"');
    expect(typeErrors([file])).toEqual([]);
  });

  test("a strategy sees every element, key and value", async () => {
    const {functions} = await build(
      "export interface Doc { pair: [string, number]; map: Map<string, number>; set: Set<string> }",
      "Doc",
      'const FakerStrategy = (ctx) => ctx.typeText === "string" ? JSON.stringify(ctx.path) : undefined;',
    );
    expect(functions.generateDoc!()).toEqual({
      pair: ["pair", expect.any(Number)],
      map: new Map([["map", expect.any(Number)]]),
      set: new Set(["set"]),
    });
  });
});

describe("members named by symbols", () => {
  const types = `declare const brand: unique symbol;
export type Tagged = { a: string; list: number[] } & { readonly [brand]: true };
export class Stack { items: string[] = []; *[Symbol.iterator]() { yield* this.items; } }
export class Secret { #key = 1; a = this.#key; }
export interface Registry extends Map<string, number> { label: string }
export interface Leaf { "__@mine@1": string }
export interface Doc {
  tagged: Tagged;
  tags: Tagged[];
  either: Tagged | string;
  inline: { b: string; readonly [brand]: 1 };
  bare: { readonly [brand]: 1 };
  bares: { readonly [brand]: 1 }[];
  stack: Stack;
  stacks: Stack[];
  secret: Secret;
  registry: Registry;
  bytes: Uint8Array;
  url: URL;
  promise: Promise<string>;
  pattern: RegExp;
  weak: WeakMap<Secret, string>;
  iterable: Iterable<string>;
  buffer: ArrayBuffer;
  element: HTMLElement;
  lists: string[] & { label: string };
  leaf: Leaf;
}`;

  test("never show TypeScript's internal names", async () => {
    const {code, file, functions, warnings} = await build(types, "Doc, Stack, Tagged", 'const GenGenConfig = { indexSignatures: "warn" } as const;\nconst FakerOverrides = { iterator: "1" };');
    const withoutMine = code.replaceAll("__@mine@1", "");
    expect(withoutMine).not.toMatch(/__[@#]/);
    expect(warnings.join("\n")).not.toMatch(/__[@#]/);
    for (const [name, type] of [["stack", "generateStack()"], ["bytes", "{} as Uint8Array<ArrayBufferLike>"], ["url", "{} as URL"], ["promise", "{} as Promise<string>"], ["pattern", "{} as RegExp"], ["element", "{} as HTMLElement"]]) {
      expect(code).toContain(`  ${name}: ${type},`);
    }
    const doc = functions.generateDoc!();
    expect(doc.tagged).toEqual({a: expect.any(String), list: expect.any(Array)});
    expect(doc.inline).toEqual({b: expect.any(String)});
    expect(doc.secret).toEqual({a: expect.any(Number)});
    expect(doc.leaf).toEqual({"__@mine@1": expect.any(String)});
    expect(functions.generateStack!({items: ["a"]})).toEqual({items: ["a"]});
    expect(typeErrors([file])).toEqual([]);
  });

  test("built-in types whose members gen-gen can make stay objects", async () => {
    const {functions} = await build("export interface Doc { error: Error; file: File; dates: DateConstructor }", "Doc");
    expect(functions.generateDoc!()).toMatchObject({
      error: {name: expect.any(String), message: expect.any(String)},
      file: {name: expect.any(String), size: expect.any(Number)},
      dates: {prototype: expect.any(Date)},
    });
  });

  test("give the same file in every program", async () => {
    const {code} = await build(types, "Doc, Stack, Tagged");
    // Symbols in the types before these raise the numbers TypeScript gives them.
    const other = await build(`${"declare const extra: unique symbol; export interface Extra { [extra]: 1 }\n"}${types}`, "Doc, Stack, Tagged");
    expect(other.code).toBe(code);
  });
});

describe("collections that contain themselves", () => {
  // `Json` is exported because TypeScript spells out types that data-gen.ts can't name. For unions of
  // tuples like this one, that is a million characters and more.
  test("end after a level of children", async () => {
    const {code, file, functions} = await build(
      `type Chain = [string, Chain | null];
type Branch = [string, Branch[]];
type Short = [string, Short?];
type Tail = [string, ...Tail[]];
export type Json = string | Map<string, Json> | [Json, Json];
type Maps = Map<string, Maps>;
type Endless = [string, Endless];
type Grow<T> = [T, Grow<[T, T]> | null];
type Wide<T> = Map<string, Wide<T[]>>;
type Lists<T> = { v: T } | Lists<T[]>[];
interface Inline { name: string; children: Map<string, Inline>; peers: Set<Inline>; pair: [Inline | null, string] }
export interface Doc {
  chain: Chain; branch: Branch; short: Short; tail: Tail; json: Json; maps: Maps; endless: Endless;
  grow: Grow<string>; wide: Wide<string>; lists: Lists<string>; inline: Inline;
}`,
      "Doc",
    );
    expect(code.length).toBeLessThan(200_000);
    for (const doc of times(() => functions.generateDoc!())) {
      expect([2, undefined]).toContain(doc.chain[1]?.length);
      expect(doc.branch[1][0]).toEqual([expect.any(String), []]);
      expect(doc.short).toEqual([expect.any(String), [expect.any(String)]]);
      expect(doc.tail).toEqual([expect.any(String), [expect.any(String)]]);
      expect([...doc.maps.values()][0]).toEqual(new Map());
      const [child] = doc.inline.children.values();
      expect(child).toEqual({name: expect.any(String), children: new Map(), peers: new Set(), pair: [null, expect.any(String)]});
    }
    expect(typeErrors([file])).toEqual([]);
  });

  test("keep their types below a choice", async () => {
    const {file, functions} = await build(
      `export interface Tree { value: 1 | Set<Date> | Branch }
export type Branch = Tree | [Set<Branch>, Map<Tree, Branch>];
export interface Step { kind: 1; steps: Step[] }
export interface Path { path?: [...Path[], number, "a"] | Step[] }`,
      "Tree, Path",
    );
    times(() => [functions.generateTree!(), functions.generatePath!()]);
    expect(typeErrors([file])).toEqual([]);
  });

  test("end when they lead back to a function", async () => {
    const {file, functions} = await build(
      `export interface Node { name: string; children: Map<string, Node>; peers: Set<Node>; next: [number, Node | null]; rest: [string, ...Node[]]; maybe: [Node?] }
export interface Loop { loop: [Loop] }
export interface Holder { list: Loop[]; map: Map<string, Loop>; set: Set<Loop>; optional: [string, Loop?]; either: [Loop] | string }`,
      "Node, Loop, Holder",
    );
    for (const node of times(() => functions.generateNode!())) {
      expect(node.children.size).toBeGreaterThan(0);
      for (const child of [...node.children.values(), ...node.peers, ...node.rest.slice(1), ...node.maybe]) {
        expect(child).toEqual({name: expect.any(String), children: new Map(), peers: new Set(), next: [expect.any(Number), null], rest: [expect.any(String)], maybe: []});
      }
    }
    expect(functions.generateHolder!()).toEqual({list: [], map: new Map(), set: new Set(), optional: [expect.any(String)], either: expect.any(String)});
    expect(functions.generateLoop!().loop).toHaveLength(1);
    expect(typeErrors([file])).toEqual([]);
    expect(typeErrors([file], {exactOptionalPropertyTypes: true})).toEqual([]);
  });
});

type Kind = "required" | "optional" | "rest";

type Shape =
  | {kind: "leaf"; text: string; fits: (value: unknown) => boolean}
  | {kind: "ref"; to: number}
  | {kind: "list" | "set" | "null"; of: Shape}
  | {kind: "map"; key: Shape; of: Shape}
  | {kind: "union"; of: Shape[]}
  | {kind: "tuple"; readonly: boolean; of: {kind: Kind; of: Shape}[]}
  | {kind: "object"; fields: {optional: boolean; of: Shape}[]};

const PRELUDE = `export enum Color { Red = "red", Blue = "blue" }
export enum Level { Low, High = 5 }
export type Id = string & { readonly __brand: "Id" };
`;

const isOneOf = (...values: unknown[]) => (value: unknown) => values.includes(value);
const LEAVES: Extract<Shape, {kind: "leaf"}>[] = [
  {kind: "leaf", text: "string", fits: (value) => typeof value === "string"},
  {kind: "leaf", text: "number", fits: (value) => typeof value === "number"},
  {kind: "leaf", text: "boolean", fits: (value) => typeof value === "boolean"},
  {kind: "leaf", text: '"a"', fits: isOneOf("a")},
  {kind: "leaf", text: "1", fits: isOneOf(1)},
  {kind: "leaf", text: "true", fits: isOneOf(true)},
  {kind: "leaf", text: '"a" | "b"', fits: isOneOf("a", "b")},
  {kind: "leaf", text: '"b" | 2', fits: isOneOf("b", 2)},
  {kind: "leaf", text: "Date", fits: (value) => value instanceof Date},
  {kind: "leaf", text: "Color", fits: isOneOf("red", "blue")},
  {kind: "leaf", text: "Level", fits: isOneOf(0, 5)},
  {kind: "leaf", text: "Id", fits: (value) => typeof value === "string"},
];

function random(seed: number): (below: number) => number {
  let state = seed >>> 0;
  return (below) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

/** Types that refer to each other at random. The first ones are objects, and those can be imported. */
function randomTypes(seed: number) {
  const pick = random(seed);
  const count = 1 + pick(5);
  const objects = 1 + pick(count);
  const object = (depth: number): Shape => ({
    kind: "object",
    fields: Array.from({length: 1 + pick(3)}, () => ({optional: pick(4) === 0, of: shape(depth - 1)})),
  });
  const tuple = (depth: number): Shape => {
    const required = Array.from({length: pick(3)}, () => ({kind: "required" as Kind, of: shape(depth - 1)}));
    const optional = Array.from({length: pick(3) === 0 ? 1 + pick(2) : 0}, () => ({kind: "optional" as Kind, of: shape(depth - 1)}));
    const rest = pick(4) === 0 ? [{kind: "rest" as Kind, of: shape(depth - 1)}] : [];
    // Only elements without optional ones can follow a rest element.
    const of = optional.length === 0 && pick(2) === 0 ? [...rest, ...required] : [...required, ...optional, ...rest];
    // TypeScript reads `[...T[]]` as `T[]`.
    const [only] = of;
    return only?.kind === "rest" && of.length === 1 ? {kind: "list", of: only.of} : {kind: "tuple", readonly: pick(4) === 0, of};
  };
  const collection = (depth: number): Shape => {
    const roll = pick(4);
    if (roll < 2) return tuple(depth);
    return roll < 3 ? {kind: "map", key: shape(depth - 1), of: shape(depth - 1)} : {kind: "set", of: shape(depth - 1)};
  };
  const shape = (depth: number): Shape => {
    const roll = pick(16);
    if (roll < 4) return {kind: "ref", to: pick(count)};
    if (depth <= 0 || roll < 7) return LEAVES[pick(LEAVES.length)]!;
    if (roll < 11) return collection(depth);
    if (roll < 12) return {kind: "list", of: shape(depth - 1)};
    if (roll < 13) return {kind: "null", of: shape(depth - 1)};
    return roll < 15 ? {kind: "union", of: Array.from({length: 2 + pick(2)}, () => shape(depth - 1))} : object(depth);
  };
  const types = Array.from({length: count}, (_, index): Shape => {
    if (index < objects) return object(3);
    // An alias can refer to a later alias only inside another type.
    return pick(3) > 0 ? collection(2) : {kind: "union", of: [{kind: "ref", to: pick(objects)}, collection(2)]};
  });
  const imported = types.flatMap((_, index) => (index === 0 || (index < objects && pick(2) === 0) ? [index] : []));
  return {types, objects, imported};
}

function typeText(shape: Shape): string {
  switch (shape.kind) {
    case "leaf": return shape.text;
    case "ref": return `T${shape.to}`;
    case "list": return `(${typeText(shape.of)})[]`;
    case "set": return `Set<${typeText(shape.of)}>`;
    case "map": return `Map<${typeText(shape.key)}, ${typeText(shape.of)}>`;
    case "null": return `(${typeText(shape.of)}) | null`;
    case "union": return shape.of.map((member) => `(${typeText(member)})`).join(" | ");
    case "tuple": {
      const elements = shape.of.map(({kind, of}) => (kind === "rest" ? `...(${typeText(of)})[]` : `(${typeText(of)})${kind === "optional" ? "?" : ""}`));
      return `${shape.readonly ? "readonly " : ""}[${elements.join(", ")}]`;
    }
    case "object": return `{ ${shape.fields.map(({optional, of}, i) => `p${i}${optional ? "?" : ""}: ${typeText(of)};`).join(" ")} }`;
  }
}

/** The depths at which gen-gen stops writing objects and lists that have no function of their own. */
const MAX_DEPTH = 8;
const MAX_LISTS = 8;

/** Whether each type has a finite value that gen-gen can write before it reaches `MAX_DEPTH`. */
function reachesAnEnd(types: Shape[], imported: number[]): (index: number) => boolean {
  const known = types.map(() => Infinity);
  const depth = (shape: Shape): number => {
    switch (shape.kind) {
      case "ref": return !imported.includes(shape.to) ? known[shape.to]! : known[shape.to]! < MAX_DEPTH ? -Infinity : Infinity;
      case "union": return 1 + Math.min(...shape.of.map(depth));
      case "tuple": return Math.max(-Infinity, ...shape.of.map(({kind, of}) => (kind === "required" ? 1 + depth(of) : -Infinity)));
      case "object": return Math.max(0, ...shape.fields.map(({optional, of}) => (optional ? -Infinity : 2 + depth(of))));
      default: return -Infinity;
    }
  };
  for (let changed = true; changed; ) {
    changed = false;
    types.forEach((shape, index) => {
      const next = depth(shape);
      changed ||= next < known[index]!;
      known[index] = Math.min(known[index]!, next);
    });
  }
  return (index) => known[index]! < MAX_DEPTH;
}

const isEmptyObject = (value: unknown): boolean =>
  typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype && Object.keys(value).length === 0;

describe("random types", () => {
  test(`${CASES} sets of types`, async () => {
    const files: {file: string; exact: boolean}[] = [];
    for (let seed = FIRST_SEED; seed < FIRST_SEED + CASES; seed += 1) {
      const {types, objects, imported} = randomTypes(seed);
      const source =
        PRELUDE +
        types
          .map((shape, index) => (index < objects ? `export interface T${index} ${typeText(shape)}` : `export type T${index} = ${typeText(shape)};`))
          .join("\n");
      // Without optional properties, which are written as `undefined`, code has to suit this option too.
      const exact = seed % 2 === 0;
      const {code, file, functions} = await build(
        source,
        imported.map((index) => `T${index}`).join(", "),
        exact ? 'const GenGenConfig = { optionalProperties: "omit" } as const;' : "",
      );
      files.push({file, exact});
      expect(code).not.toContain("__@");

      const ends = reachesAnEnd(types, imported);
      const fits = (value: any, shape: Shape, depth: number, lists: number): boolean => {
        const inside = (item: unknown, of: Shape): boolean => fits(item, of, depth + 1, lists + 1);
        switch (shape.kind) {
          case "leaf": return shape.fits(value);
          case "ref": return imported.includes(shape.to) ? fits(value, types[shape.to]!, 0, 0) : fits(value, types[shape.to]!, depth, lists);
          case "list": return Array.isArray(value) && value.length < 4 && value.every((item) => inside(item, shape.of));
          case "set": return value instanceof Set && value.size < 4 && [...value].every((item) => inside(item, shape.of));
          case "map": return value instanceof Map && value.size < 4 && [...value].every(([key, item]) => inside(key, shape.key) && inside(item, shape.of));
          case "null": return value === null || fits(value, shape.of, depth + 1, lists);
          case "union": return shape.of.some((member) => fits(value, member, depth + 1, lists));
          case "tuple": {
            if (!Array.isArray(value)) return lists >= MAX_LISTS && isEmptyObject(value);
            const required = shape.of.filter(({kind}) => kind === "required").length;
            if (value.length < required || value.length > shape.of.length) return false;
            // Only the elements that don't have to be there can be missing: the last of them first.
            let missing = shape.of.length - value.length;
            const present = shape.of.toReversed().filter(({kind}) => kind === "required" || missing-- <= 0).toReversed();
            return present.every(({of}, i) => inside(value[i], of));
          }
          case "object": {
            if (depth > MAX_DEPTH && isEmptyObject(value)) return true;
            if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype) return false;
            return shape.fields.every(({optional, of}, i) => (optional && value[`p${i}`] === undefined) || fits(value[`p${i}`], of, depth + (optional ? 3 : 2), 0));
          }
        }
      };
      for (const index of imported) {
        for (let run = 0; run < 20; run += 1) {
          let value: unknown;
          try {
            value = functions[`generateT${index}`]!();
          } catch (error) {
            throw new Error(`Seed ${seed}: generateT${index} threw ${error} for\n${source}`);
          }
          if (ends(index) && !fits(value, types[index]!, 0, 0)) {
            throw new Error(`Seed ${seed}: generateT${index} returned ${Bun.inspect(value, {depth: 20})} for\n${source}\n${code}`);
          }
        }
      }
    }
    for (const exact of [false, true]) {
      const errors = typeErrors(files.filter((entry) => entry.exact === exact).map(({file}) => file), {exactOptionalPropertyTypes: exact})
        // Some random aliases contain themselves in a way that TypeScript doesn't allow.
        .filter((error) => !/types\.ts: Type alias '\w+' circularly references itself/.test(error));
      expect({exact, count: errors.length, errors: errors.slice(0, 12)}).toEqual({exact, count: 0, errors: []});
    }
  }, 600_000);
});
