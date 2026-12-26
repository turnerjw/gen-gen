import fs from "node:fs";
import path from "node:path";

import {faker} from "@faker-js/faker";
import {generateDataFile} from "@trnr/gen-gen";
import {describe, expect, test} from "bun:test";
import {isExtensionManifest, manifestProblems} from "kubb/kit";

import manifest from "../kubb-extension.json";
import {pluginGenGen, type PluginGenGenOptions} from "../src/index.js";
import {generate, typeErrors, type Generated} from "./kubb.js";

const ref = (name: string) => ({$ref: `#/components/schemas/${name}`});
const object = (properties: Record<string, object>, required = Object.keys(properties)) => ({type: "object", required, properties});
const string = {type: "string"};
const spec = (schemas: Record<string, object>, paths: object = {}) => ({
  openapi: "3.1.0",
  info: {title: "Test", version: "1.0.0"},
  paths,
  components: {schemas},
});

const SHOP = spec({
  Address: object({city: string, zip: string}),
  Tag: object({label: string, color: string}),
  Status: {type: "string", enum: ["active", "blocked"]},
  Customer: object(
    {
      id: {type: "string", format: "uuid"},
      email: {type: "string", format: "email"},
      status: ref("Status"),
      address: ref("Address"),
      tags: {type: "array", items: ref("Tag")},
      settings: object({theme: string, limits: object({max: {type: "integer"}})}),
      nickname: {type: ["string", "null"]},
      note: string,
    },
    ["id", "email", "status", "address", "tags", "settings", "nickname"],
  ),
});

type Functions = Record<string, (overrides?: any) => any>;
const load = ({dir}: Generated): Promise<Functions> => import(path.join(dir, "mocks/index.ts"));

async function build(name: string, input: object, options?: PluginGenGenOptions): Promise<Generated & {functions: Functions}> {
  const generated = await generate(name, input, options);
  expect(typeErrors(generated.dir)).toEqual([]);
  return {...generated, functions: await load(generated)};
}

describe("generated functions", () => {
  test("take an object, or a callback with nested helpers", async () => {
    const {functions, dir} = await build("helpers", SHOP);
    const customer = functions.generateCustomer!({email: "a@b.c", address: {city: "Oslo"}});
    expect(customer.email).toBe("a@b.c");
    expect(customer.address).toEqual({city: "Oslo", zip: expect.any(String)});

    const nested = functions.generateCustomer!((helpers: any) => ({
      address: helpers.generateAddress({zip: "1"}),
      settings: helpers.generateSettings((inner: any) => ({limits: inner.generateLimits({max: 3})})),
      tags: [helpers.generateTagsItem({label: "one"}), ...helpers.generateTagsItems(2, {color: "red"})],
    }));
    expect(nested.address.zip).toBe("1");
    expect(nested.settings.limits).toEqual({max: 3});
    expect(nested.tags.map(({label}: any) => label === "one")).toEqual([true, false, false]);
    expect(nested.tags[2].color).toBe("red");
    expect(functions.generateStatus!("blocked")).toBe("blocked");

    // The same calls have to compile, and wrong ones must not.
    const usage = `import { generateCustomer } from "./mocks/index";
export const ok = generateCustomer(({ generateAddress, generateTagsItem, generateTagsItems }) => ({
  address: generateAddress({ zip: "1" }),
  tags: [generateTagsItem(() => ({ label: "x" })), ...generateTagsItems(2)],
}));
// @ts-expect-error a wrong type
generateCustomer({ email: 1 });
// @ts-expect-error an unknown helper
generateCustomer(({ generateNothing }) => ({}));
`;
    expect(typeErrors(dir, {"usage.ts": usage})).toEqual([]);
  });

  test("type nested overrides the way they merge", async () => {
    const schemas = spec({
      Address: object({city: string, zip: string, place: object({x: {type: "number"}, y: {type: "number"}})}),
      Cat: object({kind: {const: "cat"}, name: string, home: ref("Address"), lives: {type: "integer"}}),
      Dog: object({kind: {const: "dog"}, name: string, home: ref("Address"), tricks: {type: "array", items: string}}),
      Owner: object(
        {
          home: ref("Address"),
          work: ref("Address"),
          old: {anyOf: [ref("Address"), {type: "null"}]},
          settings: object({theme: string, limits: object({max: {type: "integer"}, min: {type: "integer"}})}),
          pet: {oneOf: [ref("Cat"), ref("Dog")]},
          photo: {type: "string", format: "binary"},
          addresses: {type: "array", items: ref("Address")},
        },
        ["home", "old", "pet", "photo", "addresses"],
      ),
    });
    const usage = (deep: string, optional: string, whole: string) => `import { generateOwner } from "./mocks/index";
${deep}generateOwner({ home: { place: { x: 1 } } });
${deep}generateOwner(({ generateHome }) => ({ home: generateHome({ place: { x: 1 } }) }));
${deep}generateOwner(() => ({ home: { place: { x: 1 } } }));
${deep}generateOwner({ old: { city: "Oslo" } });
${deep}generateOwner({ pet: { name: "Rex", home: { city: "Oslo" } } });
${optional}generateOwner({ work: { place: { x: 1 } } });
${optional}generateOwner({ settings: { limits: { max: 1 } } });
generateOwner({ old: null, photo: new Blob(), addresses: [] });
${whole}generateOwner({ home: { place: { x: "1" } } });
${whole}generateOwner({ home: { plaec: {} } });
${whole}generateOwner({ work: { place: { z: 1 } } });
${whole}generateOwner({ old: { place: { x: "1" } } });
${whole}generateOwner({ pet: { kind: "cat" } });
${whole}generateOwner({ pet: { lives: 9 } });
${whole}generateOwner({ photo: { size: 1 } });
${whole}generateOwner(({ generatePhoto }) => ({}));
${whole}generateOwner({ addresses: [{ city: "Oslo" }] });
`;
    const wrong = "// @ts-expect-error\n";
    const {dir, functions} = await build("deep-types", schemas);
    expect(typeErrors(dir, {"usage.ts": usage("", "", wrong)})).toEqual([]);

    const omitted = await build("deep-types-omit", schemas, {optionalProperties: "omit"});
    expect(typeErrors(omitted.dir, {"usage.ts": usage("", wrong, wrong)})).toEqual([]);

    const shallow = await build("shallow-types", schemas, {deepMerge: false});
    expect(typeErrors(shallow.dir, {"usage.ts": usage(wrong, wrong, wrong)})).toEqual([]);

    // Every override that type-checks gives a whole value.
    const place = {x: 1, y: expect.any(Number)};
    const address = {city: expect.any(String), zip: expect.any(String), place};
    for (let run = 0; run < 100; run++) {
      const owner = functions.generateOwner!({
        home: {place: {x: 1}},
        work: {place: {x: 1}},
        old: {place: {x: 1}},
        settings: {limits: {max: 1}},
        pet: {home: {place: {x: 1}}},
      });
      expect(owner).toMatchObject({home: address, work: address, old: address, pet: {home: address}});
      expect(owner.settings).toEqual({theme: expect.any(String), limits: {max: 1, min: expect.any(Number)}});
    }

    // A file is one value, with and without deep merge.
    for (const {generateOwner} of [functions, shallow.functions]) {
      const photo = new Blob(["a"]);
      const helpers: string[] = [];
      const owner = generateOwner!((nested: object) => {
        helpers.push(...Object.keys(nested));
        return {photo};
      });
      expect(owner.photo).toBe(photo);
      expect(generateOwner!().photo).toBeInstanceOf(Blob);
      expect(helpers).toContain("generateHome");
      expect(helpers).not.toContain("generatePhoto");
    }
  }, 30_000);

  test("pick the variant that the overrides ask for", async () => {
    const variant = (kind: string, property: string) => object({kind: {const: kind}, [property]: string});
    const {functions} = await build(
      "variants",
      spec({
        Cat: variant("cat", "meow"),
        Dog: variant("dog", "bark"),
        Pet: {oneOf: [ref("Cat"), ref("Dog")], discriminator: {propertyName: "kind", mapping: {cat: "#/components/schemas/Cat", dog: "#/components/schemas/Dog"}}},
      }, {"/pet": {get: {operationId: "getPet", responses: {200: {description: "", content: {"application/json": {schema: ref("Pet")}}}}}}}),
    );
    for (let run = 0; run < 50; run++) {
      expect(functions.generatePet!({kind: "dog"})).toEqual({kind: "dog", bark: expect.any(String)});
      expect(functions.generateGetPetStatus200!({kind: "cat"})).toEqual({kind: "cat", meow: expect.any(String)});
    }
  });

  test("keep schemas that contain themselves short", async () => {
    const {functions} = await build(
      "circular",
      spec({
        Tree: object({name: string, children: {type: "array", items: ref("Tree")}}),
        Person: object({friend: ref("Person"), team: ref("Team")}, []),
        Team: object({members: {type: "array", minItems: 2, items: ref("Person")}}),
      }),
    );
    const depth = (tree: any): number => 1 + Math.max(0, ...tree.children.map(depth));
    for (let run = 0; run < 100; run++) {
      expect(depth(functions.generateTree!())).toBe(2);
      expect(JSON.stringify(functions.generatePerson!()).length).toBeLessThan(2000);
      expect(functions.generateTeam!().members.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("overrides", () => {
  test("match by path, name and type, and may be values or functions", async () => {
    const {functions, warnings} = await build("overrides", SHOP, {
      fakerOverrides: {
        "Customer.email": (faker) => faker.internet.exampleEmail(),
        "customer . settings . THEME": "dark",
        city: () => "Oslo",
        StatusKey: () => {
          return "blocked";
        },
        number: 7,
        Tag: () => ({label: "t", color: "c"}),
        nickname: null,
        zip: () => {
          const digit = "1";
          return digit.repeat(4);
        },
      },
    });
    expect(warnings).toEqual([]);
    expect(functions.generateCustomer!()).toMatchObject({
      email: expect.stringMatching(/@example\./),
      status: "blocked",
      address: {city: "Oslo", zip: "1111"},
      nickname: null,
      settings: {theme: "dark", limits: {max: 7}},
    });
    expect(functions.generateCustomer!().tags[0]).toEqual({label: "t", color: "c"});
    expect(functions.generateStatus!()).toBe("blocked");
  });

  test("match what they match in gen-gen, with the same warnings", async () => {
    const fakerOverrides = {
      "Customer.emial": "1",
      "Customer.address.city": "2",
      "customer.SETTINGS.limits.max": 3,
      label: "4",
      "string | null": "5",
      StatusKey: "active",
      colour: "7",
    };
    const {dir, read, warnings} = await generate("parity", SHOP, {fakerOverrides});
    const input = path.join(dir, "data-gen.ts");
    fs.writeFileSync(
      input,
      `import type { Address, Tag, Customer } from "./types";
const FakerOverrides = ${JSON.stringify(fakerOverrides)};
/**
 * Generated below - DO NOT EDIT
 */
`,
    );
    const genGen = await generateDataFile({input});
    const paths = (code: string) => code.match(/^export type FakerOverridePaths =[^;]*/m)?.[0];
    expect(paths(read("mocks/genGenHelpers.ts"))).toBe(paths(genGen.content));
    expect(warnings).toEqual(genGen.warnings);
    expect(warnings).toHaveLength(3);

    const line = (code: string, property: string) => code.match(new RegExp(`^ *${property}: (.*),$`, "m"))?.[1];
    const customer = read("mocks/generateCustomer.ts");
    for (const property of ["max", "nickname"]) {
      expect(line(customer, property)).toBe(line(genGen.content, property)!);
    }
  });

  test("give a clear error for a function that can't be copied", async () => {
    const failure = await generate("bad-override", SHOP, {fakerOverrides: {email: faker.internet.email}}).catch(
      (error: AggregateError) => error,
    );
    expect(String((failure as AggregateError).errors[0])).toContain('The faker override for "email" is a function whose source');
  });

  test("come before the strategy, which sees the schema", async () => {
    const seen: string[] = [];
    const {functions} = await build("strategy", SHOP, {
      fakerOverrides: {"Customer.id": "overridden"},
      fakerStrategy: ({path, propertyName, rootTypeText, typeText, schema}) => {
        seen.push([rootTypeText, path, typeText, schema.type].join(" "));
        if (propertyName === "id" || schema.type === "email") {
          return "'from strategy'";
        }
        return schema.type === "integer" ? (faker) => faker.number.int({min: 5, max: 5}) : undefined;
      },
    });
    expect(functions.generateCustomer!()).toMatchObject({id: "overridden", email: "from strategy", settings: {limits: {max: 5}}});
    expect(seen).toContain("Customer settings.limits.max number integer");
    expect(seen).toContain("Customer status StatusKey enum");
    expect(seen).toContain("Customer nickname string | null string");
    expect(seen.filter((entry) => entry.startsWith("Customer id "))).toEqual([]);
  });
});

describe("settings", () => {
  test("deepMerge: false replaces nested objects", async () => {
    const {functions} = await build("shallow", SHOP, {deepMerge: false});
    expect(functions.generateCustomer!({address: {city: "Oslo"}}).address).toEqual({city: "Oslo"});
  });

  test("optionalProperties: omit leaves optional properties out", async () => {
    const included = await build("include", SHOP);
    const omitted = await build("omit", SHOP, {optionalProperties: "omit"});
    expect(included.functions.generateCustomer!()).toHaveProperty("note", expect.any(String));
    expect(omitted.functions.generateCustomer!()).not.toHaveProperty("note");
  });

  test("seed and locale", async () => {
    const seeded = await build("seed", SHOP, {seed: 5, locale: "de"});
    expect(seeded.read("mocks/generateAddress.ts")).toContain("import { fakerDE as faker } from '@faker-js/faker'");
    expect(seeded.read("mocks/generateAddress.ts")).toContain("faker.seed(5);");
  });

  test("exclude writes values in place, even of a schema that contains itself", async () => {
    const {functions} = await build(
      "exclude",
      spec({
        Part: object({name: string, parts: {type: "array", items: ref("Part")}, spare: ref("Part")}, ["name", "parts"]),
        Machine: object({main: ref("Part")}),
      }),
      {exclude: [{type: "schemaName", pattern: "Part"}]},
    );
    expect(Object.keys(functions)).toEqual(["generateMachine"]);
    expect(functions.generateMachine!()).toEqual({main: {name: expect.any(String), parts: [], spare: undefined}});
  });

  test("output.mode: file writes one file", async () => {
    const generated = await generate("single-file", "hard.yaml", {output: {path: "mocks.ts", mode: "file"}, seed: 1});
    expect(typeErrors(generated.dir)).toEqual([]);
    expect(fs.readdirSync(generated.dir)).not.toContain("mocks");
    expect(generated.read("mocks.ts").match(/faker\.seed\(1\)/g)).toHaveLength(1);
    const functions: Functions = await import(path.join(generated.dir, "mocks.ts"));
    expect(functions.generateUser!({name: "Ada"}).name).toBe("Ada");
  });

  test("group and resolver change where files go and what they are called", async () => {
    const paths = {"/a": {get: {operationId: "getA", tags: ["things"], responses: {200: {description: "", content: {"application/json": {schema: ref("Tag")}}}}}}};
    const {functions, read} = await build("group", {...SHOP, paths}, {
      output: {path: "mocks", barrel: {type: "named"}},
      group: {type: "tag"},
      resolver: {name: (name) => `make${name.replace(/\W/g, "")}`},
    });
    expect(functions.makeCustomer!({note: "x"}).note).toBe("x");
    expect(read("mocks/genGenHelpers.ts")).toContain("GenGenHelpers");
  });
});

test("the types follow the options of plugin-ts and the adapter", async () => {
  const combinations = {
    "types-exported": [{operations: "export", optionalType: "questionTokenAndUndefined"}, {dateType: "date"}],
    "types-plain": [{enum: {typeSuffix: "", constCasing: "pascalCase"}, syntaxType: "interface"}, {unknownType: "any"}],
  } as const;
  for (const [name, [tsOptions, adapterOptions]] of Object.entries(combinations)) {
    const {dir} = await generate(name, "hard.yaml", {}, tsOptions, adapterOptions);
    expect(typeErrors(dir)).toEqual([]);
  }
}, 30_000);

test("schemas without a valid value get a warning", async () => {
  const {functions, warnings} = await build(
    "impossible",
    spec({
      Endless: object({next: ref("Endless")}),
      Odd: object({code: {type: "string", pattern: "^(?<=a)b$"}}),
    }),
  );
  expect(warnings).toEqual([
    "Endless requires another Endless in every value, so no finite value exists for it.",
    'No value found for the pattern "^(?<=a)b$". Add an example to the schema or a faker override.',
  ]);
  expect(functions.generateEndless!()).toEqual({next: undefined});
});

test("kubb-extension.json describes the plugin", () => {
  expect(manifestProblems(manifest)).toEqual([]);
  expect(isExtensionManifest(manifest)).toBe(true);
  expect(manifest.name).toBe(pluginGenGen().name);
});
