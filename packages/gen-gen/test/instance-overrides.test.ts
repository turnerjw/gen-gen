import {afterAll, describe, expect, test} from "bun:test";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import vm from "node:vm";

import {generateDataFile} from "../src/generator.js";

const TYPES = `
export class Money {
  constructor(public amount = 5, public currency = "NOK") {}
  format(): string { return this.amount + " " + this.currency; }
}
export interface Value { a: string; b: string; inner: { x: number; y: number } }
export interface Holder { value: Value; deep: { value: Value }; list: Value[] }
export interface Order { id: string; price: Money; prices: Money[]; tags: Map<string, number>; groups: Set<string>[] }
export interface Problem { error: Error; files: File[] }
`;

type Generators = Record<string, (overrides?: unknown) => any>;

const dirs: string[] = [];
afterAll(() => Promise.all(dirs.map((dir) => fs.rm(dir, {recursive: true, force: true}))));

/** Generates functions for `imports` and runs the file. `lines` go above the generated code. */
async function build(imports: string, lines = ""): Promise<Generators> {
  const root = path.join(process.cwd(), ".tmp");
  await fs.mkdir(root, {recursive: true});
  const cwd = await fs.mkdtemp(path.join(root, "gen-gen-instances-"));
  dirs.push(cwd);
  await fs.writeFile(path.join(cwd, "types.ts"), TYPES);
  const file = path.join(cwd, "data-gen.ts");
  await fs.writeFile(
    file,
    `import type { ${imports} } from "./types";\n${lines}\n/**\n * Generated below - DO NOT EDIT\n */\n`,
  );
  await generateDataFile({cwd});
  return (await import(pathToFileURL(file).href)) as Generators;
}

class Point {
  x = 1;
}
class SecretPoint extends Point {
  #y = 2;
  get y() {
    return this.#y;
  }
}

/** Runs code in another realm, as Jest and Vitest do with tests. Its `Object` isn't this one's. */
const foreign = (code: string): any => vm.runInNewContext(`(${code})`);

const INSTANCES: Record<string, object> = {
  "a class instance": new Point(),
  "an instance of a subclass": new SecretPoint(),
  "an instance without fields": new (class Empty {})(),
  "an object with a prototype of its own": Object.create({inherited: 1}),
  "a Map": new Map([["a", 1]]),
  "a Set": new Set([1]),
  "a WeakMap": new WeakMap(),
  "a URL": new URL("https://example.com/a"),
  "a RegExp": /a/g,
  "an Error": new Error("boom"),
  "an Error with fields": Object.assign(new TypeError("boom"), {code: 1}),
  "a Blob": new Blob(["a"]),
  "a File": new File(["a"], "a.txt"),
  "a typed array": new Uint8Array([1, 2]),
  "a Buffer": Buffer.from("ab"),
  "an ArrayBuffer": new ArrayBuffer(2),
  "a Promise": Promise.resolve(1),
  "a Date": new Date(0),
  "an array": [1],
  "a generator": (function* () {})(),
  "Math": Math,
  "JSON": JSON,
  "a proxy of a class instance": new Proxy(new Point(), {}),
  "a proxy of a Map": new Proxy(new Map(), {}),
  "another realm's class instance": foreign("new (class { a = 1 })()"),
  "another realm's Map": foreign("new Map([['a', 1]])"),
  "another realm's Error": foreign("new Error('boom')"),
  "another realm's Date": foreign("new Date(0)"),
  "another realm's array": foreign("[1]"),
  "another realm's JSON": foreign("JSON"),
};

const partial = {a: "set", inner: {x: -1}};
const PLAIN: Record<string, object> = {
  "an object literal": partial,
  "a frozen object": Object.freeze({...partial}),
  "an object without a prototype": Object.assign(Object.create(null), partial),
  "a proxy of an object literal": new Proxy(partial, {}),
  "another realm's object": foreign("{a: 'set', inner: {x: -1}}"),
  "another realm's object without a prototype": foreign("Object.assign(Object.create(null), {a: 'set', inner: {x: -1}})"),
};

describe("with deep merge", () => {
  const generators = build("Holder");

  for (const [name, instance] of Object.entries(INSTANCES)) {
    test(`${name} replaces the generated object and stays the same`, async () => {
      const {generateHolder} = await generators;
      expect(generateHolder!({value: instance}).value).toBe(instance);
      expect(generateHolder!({deep: {value: instance}}).deep.value).toBe(instance);
      expect(generateHolder!({value: {inner: instance}}).value.inner).toBe(instance);
      expect(generateHolder!(() => ({value: instance})).value).toBe(instance);
      const nested = ({generateDeep}: Generators) => ({deep: generateDeep!({value: instance})});
      expect(generateHolder!(nested).deep.value).toBe(instance);
    });
  }

  for (const [name, plain] of Object.entries(PLAIN)) {
    test(`${name} merges`, async () => {
      const {generateHolder} = await generators;
      const merged = {a: "set", b: expect.any(String), inner: {x: -1, y: expect.any(Number)}};
      const given = structuredClone({...partial});
      expect(generateHolder!({value: plain}).value).toEqual(merged);
      expect(generateHolder!({deep: {value: plain}}).deep.value).toEqual(merged);
      expect(generateHolder!(plain)).toMatchObject({a: "set", value: {a: expect.any(String)}});
      expect({...plain}).toEqual(given);
    });
  }

  test("the other realm really is another one", () => {
    expect(Object.getPrototypeOf(foreign("{}"))).not.toBe(Object.prototype);
    expect(foreign("new Map()")).not.toBeInstanceOf(Map);
  });
});

for (const deepMerge of [true, false]) {
  describe(`with deepMerge: ${deepMerge}`, () => {
    const config = `const GenGenConfig = { deepMerge: ${deepMerge} } as const;\n`;

    test("an instance as the whole override gives its fields", async () => {
      class Draft {
        a = "Ada";
        price = new Point();
      }
      const {generateValue, generateHolder} = await build("Value, Holder", config);
      const draft = new Draft();
      for (const overrides of [draft, () => draft]) {
        const value = generateValue!(overrides);
        expect(value).toStrictEqual({a: "Ada", b: expect.any(String), inner: {x: expect.any(Number), y: expect.any(Number)}, price: draft.price});
        expect(value.price).toBe(draft.price);
      }
      const {value} = generateHolder!(({generateValue}: Generators) => ({value: generateValue!(draft)}));
      expect(value).toStrictEqual({...draft, b: expect.any(String), inner: expect.any(Object)});
      expect(Object.keys(draft)).toEqual(["a", "price"]);
    });

    test("generated instances have no helpers and nothing merges into them", async () => {
      const {generateOrder} = await build(
        "Order",
        `import { Money } from "./types";
${config}const FakerOverrides = {
  "Order.price": () => new Money(),
  "Order.prices": () => [new Money(), new Money(7)],
  "Order.tags": () => new Map([["a", 1]]),
  "Order.groups": () => [new Set(["a"])],
} as const;`,
      );
      const order = generateOrder!((helpers: Generators) => {
        expect(Object.keys(helpers)).toEqual([]);
        return {id: "a"};
      });
      expect(order.price.format()).toBe("5 NOK");
      expect(order.prices[1].format()).toBe("7 NOK");
      expect(order.tags.get("a")).toBe(1);
      expect(order.groups[0].has("a")).toBe(true);

      expect(generateOrder!({price: {amount: 1}, tags: {size: 1}})).toMatchObject({price: {amount: 1}, tags: {size: 1}});
      expect(generateOrder!({price: {amount: 1}}).price).toEqual({amount: 1});
      const tags = new Map([["b", 2]]);
      expect(generateOrder!({tags}).tags).toBe(tags);
    });

    test("a list's helpers start from its first plain object", async () => {
      const {generateHolder} = await build(
        "Holder",
        `${config}const FakerOverrides = { "Holder.list": () => [new Map(), { a: "a", b: "b" }] } as const;`,
      );
      const {list} = generateHolder!(({generateListItem, generateListItems}: Generators) => ({
        list: [generateListItem!({a: "c"}), ...(generateListItems as any)(1)],
      }));
      expect(list).toEqual([{a: "c", b: "b"}, {a: "a", b: "b"}]);
    });

    // So the types of helpers can't leave out all instances, as those of partial objects do.
    test("instances that are generated as plain objects keep their helpers", async () => {
      const {generateProblem} = await build("Problem", config);
      const {error, files} = generateProblem!(({generateError, generateFilesItem}: Generators) => ({
        error: generateError!({message: "boom"}),
        files: [generateFilesItem!({name: "a.txt"})],
      }));
      expect(error).toMatchObject({name: expect.any(String), message: "boom"});
      expect(files).toEqual([expect.objectContaining({name: "a.txt", size: expect.any(Number)})]);
    });
  });
}
