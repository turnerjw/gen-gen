import {afterAll, describe, expect, test} from "bun:test";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import ts from "typescript";

import {generateDataFile} from "../src/generator";

const RUNS = 100;
/** Random sets of types. Set RECURSION_CASES to search further and RECURSION_SEED to start somewhere else. */
const CASES = Number(process.env.RECURSION_CASES ?? 60);
const FIRST_SEED = Number(process.env.RECURSION_SEED ?? 1);

type Generators = Record<string, (overrides?: unknown) => any>;

const dirs: string[] = [];
afterAll(async () => {
  await Promise.all(dirs.map((dir) => fs.rm(dir, {recursive: true, force: true})));
});

/** Generates functions for `imports`, and returns them with the code and its type errors. */
async function build(types: string, imports: string, lines = "") {
  const root = path.join(process.cwd(), ".tmp");
  await fs.mkdir(root, {recursive: true});
  const cwd = await fs.mkdtemp(path.join(root, "gen-gen-recursive-"));
  dirs.push(cwd);
  await fs.writeFile(path.join(cwd, "types.ts"), types);
  const file = path.join(cwd, "data-gen.ts");
  await fs.writeFile(
    file,
    `import type {${imports}} from "./types";\nimport {faker} from "@faker-js/faker";\n${lines}\n/**\n * Generated below - DO NOT EDIT\n */\n`,
  );
  const {content, warnings} = await generateDataFile({cwd});
  const functions = (await import(pathToFileURL(file).href)) as Generators;
  return {code: content.slice(content.indexOf("DO NOT EDIT")), file, functions, warnings};
}

function typeErrors(files: string[]): string[] {
  const program = ts.createProgram(files, {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    strict: true,
    skipLibCheck: true,
    noEmit: true,
  });
  return ts.getPreEmitDiagnostics(program).map(({file, start, messageText}) => {
    const line = file && start !== undefined ? file.text.slice(start, start + 80).split("\n")[0] : "";
    return `${file ? path.relative(process.cwd(), file.fileName) : ""}: ${ts.flattenDiagnosticMessageText(messageText, " ")} at ${line}`;
  });
}

const times = <T>(make: () => T): T[] => Array.from({length: RUNS}, make);

describe("types that contain themselves", () => {
  test("a list of itself has one level of children, with helpers for them", async () => {
    const {file, functions} = await build("export interface Node { name: string; children: Node[] }", "Node");
    for (const node of times(() => functions.generateNode!())) {
      expect(node.children.length).toBeGreaterThan(0);
      expect(node.children.every((child: any) => typeof child.name === "string" && child.children.length === 0)).toBe(true);
    }
    const named = functions.generateNode!(({generateChildrenItem}: Generators) => ({
      children: [generateChildrenItem!({name: "a"})],
    }));
    expect(named.children).toEqual([{name: "a", children: []}]);
    expect(typeErrors([file])).toEqual([]);
  });

  test("a cycle through several types, optional properties and unions ends", async () => {
    const {file, functions} = await build(
      `export interface Author { name: string; books: Book[]; mentor?: Author }
export interface Book { title: string; author: Author; sequel: Book | null; related: Book | Author }`,
      "Author, Book",
    );
    const authors = times(() => functions.generateAuthor!());
    expect(authors.every(({books}) => books.length > 0 && books.every((book: any) => book.author.books.length === 0))).toBe(true);
    expect(authors.some(({mentor}) => mentor)).toBe(true);
    const books = times(() => functions.generateBook!());
    expect(books.some(({sequel}) => sequel)).toBe(true);
    expect(books.every(({author, related}) => author.name && (related.name ?? related.title))).toBe(true);
    expect(typeErrors([file])).toEqual([]);
  });

  test("a required union ends in a member that doesn't lead back", async () => {
    const {file, functions} = await build(
      `export interface Lit { kind: "lit"; value: number }
export interface Bin { kind: "bin"; left: Expr; right: Expr }
export interface Not { kind: "not"; inner: Expr }
export type Expr = Lit | Bin | Not`,
      "Lit, Bin, Not",
    );
    const values = times(() => functions.generateBin!());
    expect(values.some(({left}) => left.kind !== "lit")).toBe(true);
    expect(JSON.stringify(values)).not.toContain("{}");
    for (const {left} of values) {
      if (left.kind === "bin") expect([left.left.kind, left.right.kind]).toEqual(["lit", "lit"]);
    }
    expect(typeErrors([file])).toEqual([]);
  });

  test("ConcreteGenerics end", async () => {
    const {file, functions} = await build(
      `export interface Box<T> { value: T; next?: Box<T>; inner: Box<T>[] }
export interface Growing<T> { value: T; next?: Growing<T[]> }
export interface Doubling<T> { value: T; next: Doubling<[T, T]> | null }
export interface Tree { label: string; boxes: Box<Tree>[] }`,
      "Box, Growing, Doubling, Tree",
      "type ConcreteGenerics = [Box<string>, Box<Tree>, Growing<string>, Doubling<Date>];",
    );
    for (const name of ["stringBox", "TreeBox", "Tree", "stringGrowing", "DateDoubling"]) {
      expect(JSON.stringify(times(() => functions[`generate${name}`]!()))).not.toContain("{}");
    }
    expect(functions.generatestringBox!().inner[0].inner).toEqual([]);
    // `[T, T]` gets a list of any length, which TypeScript rejects whether or not types are recursive.
    expect(typeErrors([file]).filter((error) => !error.includes("Doubling"))).toEqual([]);
  });

  test("types without a function of their own keep valid values, one level deep", async () => {
    const {file, functions} = await build(
      `interface Tree { label: string; parent: Tree | null; children: Tree[]; owner?: { of: Tree } }
export interface Forest { root: Tree }`,
      "Forest",
    );
    const forests = times(() => functions.generateForest!());
    expect(JSON.stringify(forests)).not.toContain("{}");
    for (const {root} of forests) {
      expect(root.children.every((child: any) => child.label && child.children.length === 0)).toBe(true);
    }
    expect(forests.some(({root}) => root.parent)).toBe(true);
    const labelled = functions.generateForest!(({generateRoot}: Generators) => ({
      root: generateRoot!(({generateChildrenItems}: Generators) => ({children: generateChildrenItems!(2, {label: "x"})})),
    }));
    expect(labelled.root.children.map(({label}: any) => label)).toEqual(["x", "x"]);
    expect(typeErrors([file])).toEqual([]);
  });

  test("a cycle that is longer than objects can be nested ends in a valid value", async () => {
    const {file, functions} = await build(
      `interface A { b: B[] }\ninterface B { c: C }\ninterface C { d: D }\ninterface D { e: E }\ninterface E { a: A | null }
interface Text { text: string }\ninterface Link { children: Inline[] }\ntype Inline = Text | Link
interface Paragraph { inline: Inline[] }\ninterface Quote { blocks: (Paragraph | Quote)[] }
export interface Doc { a: A; blocks: (Paragraph | Quote)[]; deep: { a: { b: { c: { d: { e: string } } } } } }`,
      "Doc",
    );
    for (const {deep, ...doc} of times(() => functions.generateDoc!())) {
      expect(JSON.stringify(doc)).not.toContain("{}");
      // Not part of a cycle, so it stays as it was.
      expect(deep).toEqual({a: {b: {c: {d: {}}}}});
    }
    expect(typeErrors([file])).toEqual([]);
  });

  test("a type without a finite value still returns", async () => {
    const {file, functions} = await build(
      `export interface Loop { loop: Loop; all: Loop[] }
export interface Ping { pong: Pong }
export interface Pong { ping: Ping | Loop }
export interface Holder { list: Loop[]; maybe: Loop | null; either: Loop | string }`,
      "Loop, Ping, Pong, Holder",
    );
    expect(functions.generateLoop!()).toEqual({loop: {loop: {}, all: []}, all: []});
    expect(functions.generatePing!().pong).toBeDefined();
    expect(functions.generatePong!().ping).toBeDefined();
    expect(functions.generateHolder!()).toEqual({list: [], maybe: null, either: expect.any(String)});
    expect(typeErrors([file])).toEqual([]);

    const inline = await build(
      "interface Loop { loop: Loop }\nexport interface Holder { loop: Loop; list: Loop[]; maybe: Loop | null }",
      "Holder",
    );
    expect(inline.functions.generateHolder!()).toMatchObject({loop: {loop: {}}, list: [], maybe: null});
  });

  test("code above the marker can call the functions", async () => {
    const {functions} = await build(
      "export interface Node { children: Node[] }",
      "Node",
      "export const sample = generateNode();",
    );
    expect((functions.sample as any).children[0].children).toEqual([]);
  });

  test("a function that throws doesn't shorten later values", async () => {
    const {functions} = await build(
      "export interface Node { id: string; children: Node[] }",
      "Node",
      `let calls = 0;
const nextId = () => { calls += 1; if (calls === 2) throw new Error("no"); return "id"; };
const FakerOverrides = {"Node.id": () => nextId()};`,
    );
    expect(() => functions.generateNode!()).toThrow("no");
    expect(functions.generateNode!().children.length).toBeGreaterThan(0);
  });

  test("an empty list inside nested choices still fits its type", async () => {
    const {code, file} = await build(
      `export interface Leaf { a: string }\ninterface Item { q: Leaf | Item[] }
export interface Holder { p?: number[] | (Leaf | Item[])[] }`,
      "Leaf, Holder",
    );
    expect(code).toContain("Array.from([])");
    expect(typeErrors([file])).toEqual([]);
  });

  test("files without cycles get no helper", async () => {
    const types = "export interface Leaf { id: string }\nexport interface Node { id: string; children: Node[]; leaf: Leaf }";
    expect((await build(types, "Leaf")).code).not.toContain("Nested");
    // Overrides that replace the way back leave no cycle.
    const {code, functions} = await build(types, "Leaf, Node", 'const FakerOverrides = {"Node.children": () => []};');
    expect(code).not.toContain("Nested");
    expect(functions.generateNode!().children).toEqual([]);
    expect((await build(types, "Leaf, Node")).code).toContain("leaf: generateLeaf(),");
  });

  test("a type that contains itself through arrays alone ends in an empty array", async () => {
    const {code} = await build("export type Json = string | Json[];\nexport interface Doc { body: Json }\n", "Doc");
    expect(code).toContain(
      "body: faker.helpers.arrayElement([faker.word.noun(), Array.from({ length: faker.number.int({ min: 1, max: 3 }) }, () => faker.helpers.arrayElement([faker.word.noun(), Array.from([])]))]),",
    );
  });
});

/** A random type. `inline` is set for objects without a name. */
type Shape =
  | {kind: "leaf"; text: string; fits: (value: unknown) => boolean}
  | {kind: "ref"; to: number}
  | {kind: "list" | "null"; of: Shape}
  | {kind: "union"; of: Shape[]}
  | {kind: "object"; fields: {optional: boolean; of: Shape}[]};

const LEAVES: Extract<Shape, {kind: "leaf"}>[] = [
  {kind: "leaf", text: "string", fits: (value) => typeof value === "string"},
  {kind: "leaf", text: "number", fits: (value) => typeof value === "number"},
  {kind: "leaf", text: '"a" | "b"', fits: (value) => value === "a" || value === "b"},
  {kind: "leaf", text: "Date", fits: (value) => value instanceof Date},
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
  const count = 1 + pick(6);
  const objects = 1 + pick(count);
  const object = (depth: number): Shape => ({
    kind: "object",
    fields: Array.from({length: 1 + pick(3)}, () => ({optional: pick(4) === 0, of: shape(depth - 1)})),
  });
  const shape = (depth: number): Shape => {
    const roll = pick(12);
    if (roll < 5) return {kind: "ref", to: pick(count)};
    if (depth <= 0 || roll < 7) return LEAVES[pick(LEAVES.length)]!;
    if (roll < 9) return {kind: "list", of: shape(depth - 1)};
    if (roll < 10) return {kind: "null", of: shape(depth - 1)};
    return roll < 11 ? {kind: "union", of: [shape(depth - 1), shape(depth - 1)]} : object(depth);
  };
  const types = Array.from({length: count}, (_, index): Shape => {
    if (index < objects) return object(3);
    // An alias can refer to a later alias only inside an object or a list.
    return pick(2) === 0 ? {kind: "list", of: shape(2)} : {kind: "union", of: [{kind: "ref", to: pick(objects)}, {kind: "list", of: shape(2)}]};
  });
  const imported = types.flatMap((_, index) => (index === 0 || (index < objects && pick(2) === 0) ? [index] : []));
  return {types, objects, imported};
}

function typeText(shape: Shape): string {
  switch (shape.kind) {
    case "leaf": return shape.text;
    case "ref": return `T${shape.to}`;
    case "list": return `(${typeText(shape.of)})[]`;
    case "null": return `(${typeText(shape.of)}) | null`;
    case "union": return shape.of.map((member) => `(${typeText(member)})`).join(" | ");
    case "object": return `{ ${shape.fields.map(({optional, of}, i) => `p${i}${optional ? "?" : ""}: ${typeText(of)};`).join(" ")} }`;
  }
}

/** Every type a type refers to, directly or not. */
function reachable(shape: Shape, types: Shape[], seen = new Set<Shape>()): Set<Shape> {
  const parts =
    shape.kind === "ref" ? [types[shape.to]!]
    : shape.kind === "list" || shape.kind === "null" ? [shape.of]
    : shape.kind === "union" ? shape.of
    : shape.kind === "object" ? shape.fields.map(({of}) => of) : [];
  for (const part of parts) {
    if (!seen.has(part)) {
      seen.add(part);
      reachable(part, types, seen);
    }
  }
  return seen;
}

/** The depth at which gen-gen stops writing objects that have no function of their own. */
const MAX_DEPTH = 8;

/**
 * How much deeper than a value its innermost object without a function is, in the shortest value of
 * its type. Infinity if no value is finite.
 */
function depths(types: Shape[], imported: number[]): (shape: Shape) => number {
  const known = types.map(() => Infinity);
  const depth = (shape: Shape): number => {
    switch (shape.kind) {
      case "ref":
        return !imported.includes(shape.to) ? known[shape.to]! : known[shape.to]! < MAX_DEPTH ? -Infinity : Infinity;
      case "union": return 1 + Math.min(...shape.of.map(depth));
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
  return depth;
}

describe("random types", () => {
  test(`${CASES} sets of types`, async () => {
    const files: string[] = [];
    for (let seed = FIRST_SEED; seed < FIRST_SEED + CASES; seed += 1) {
      const {types, objects, imported} = randomTypes(seed);
      const source = types
        .map((shape, index) => (index < objects ? `export interface T${index} ${typeText(shape)}` : `export type T${index} = ${typeText(shape)};`))
        .join("\n");
      const {file, functions} = await build(source, imported.map((index) => `T${index}`).join(", "));
      files.push(file);

      const shortest = depths(types, imported);
      const recursive = (shape: Shape) => reachable(shape, types).has(shape);
      const fits = (value: any, shape: Shape, depth: number): boolean => {
        switch (shape.kind) {
          case "leaf": return shape.fits(value);
          case "ref": return fits(value, types[shape.to]!, imported.includes(shape.to) ? 0 : depth);
          case "list": return Array.isArray(value) && value.every((item) => fits(item, shape.of, depth + 1));
          case "null": return value === null || fits(value, shape.of, depth + 1);
          case "union": return shape.of.some((member) => fits(value, member, depth + 1));
          case "object": {
            if (typeof value !== "object" || value === null || Array.isArray(value) || value instanceof Date) return false;
            // The only invalid values are those of types that are no part of a cycle, as before.
            if (Object.keys(value).length === 0 && depth > MAX_DEPTH && !recursive(shape)) return true;
            return shape.fields.every(({optional, of}, i) => (optional && value[`p${i}`] === undefined) || fits(value[`p${i}`], of, depth + (optional ? 3 : 2)));
          }
        }
      };
      for (const index of imported) {
        const generate = functions[`generateT${index}`]!;
        const shape = types[index]!;
        for (let run = 0; run < 20; run += 1) {
          let value: unknown;
          try {
            value = generate();
          } catch (error) {
            throw new Error(`Seed ${seed}: generateT${index} threw ${error} for\n${source}`);
          }
          if (shortest(shape) < MAX_DEPTH && !fits(value, shape, 0)) {
            throw new Error(`Seed ${seed}: generateT${index} returned ${JSON.stringify(value)} for\n${source}`);
          }
        }
      }
    }
    expect(typeErrors(files)).toEqual([]);
  }, 600_000);
});
