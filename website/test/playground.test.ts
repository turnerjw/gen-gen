import {expect, test} from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {generateDataFile} from "../../packages/gen-gen/src/generator";
import {importNames, importTypes, splitOutput} from "../src/playground/data-gen";
import {createGenerate, type PlaygroundInput} from "../src/playground/generate";

const packageDir = path.join(import.meta.dir, "../../packages/gen-gen");
const libDir = path.dirname(Bun.resolveSync("typescript", import.meta.dir));
const libs = Object.fromEntries(
  fs
    .readdirSync(libDir)
    .filter((name) => name.startsWith("lib.") && name.endsWith(".d.ts"))
    .map((name) => [name, fs.readFileSync(path.join(libDir, name), "utf8")]),
);
const generate = createGenerate(new WebAssembly.Module(fs.readFileSync(path.join(packageDir, "src/core.wasm"))), libs);

async function runCli({types, dataGen}: PlaygroundInput) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "gen-gen-playground-"));
  try {
    fs.writeFileSync(path.join(cwd, "types.ts"), types);
    fs.writeFileSync(path.join(cwd, "data-gen.ts"), dataGen);
    const {content, warnings} = await generateDataFile({cwd, write: false});
    // Types that data-gen.ts doesn't import are written with their file's full path. The playground's
    // files are in "/".
    return {content: content.replaceAll(cwd, ""), warnings};
  } finally {
    fs.rmSync(cwd, {recursive: true, force: true});
  }
}

/** The library's examples, with their types renamed to `types.ts`. */
const examples = fs
  .readdirSync(path.join(packageDir, "example"), {withFileTypes: true})
  .filter((entry) => entry.isDirectory())
  .map(({name}): [string, PlaygroundInput] => {
    const dir = path.join(packageDir, "example", name);
    const files = fs.readdirSync(dir);
    const read = (pattern: RegExp) => fs.readFileSync(path.join(dir, files.find((file) => pattern.test(file))!), "utf8");
    return [
      name,
      {
        types: read(/types\.ts$/),
        dataGen: read(/^data-gen/).replace(/from "\.\/[\w-]*types"/, 'from "./types"'),
      },
    ];
  });

test.each(examples)("writes what the CLI writes for the %s example", async (_name, input) => {
  const {content, warnings} = generate(input);
  expect({content, warnings}).toEqual(await runCli(input));
  expect(splitOutput(content)?.generators).toContain("export function generate");
});

test("reports type errors and types that aren't imported", () => {
  const result = generate({
    types: "export interface A { b: Missing }\nexport interface B { c: string }\nexport type Id = string;\n",
    dataGen: 'import type {A} from "./types";\n',
  });
  expect(result.errors).toEqual(["types.ts:1:25 Cannot find name 'Missing'."]);
  expect(result.notImported).toEqual(["B"]);
});

test("a plain import gives enums their name back, without a warning", () => {
  const types = "export enum Color { Red, Blue }\nexport interface A { color: Color }\n";
  const dataGen = 'import type {A} from "./types";\n';
  expect(generate({types, dataGen}).namedByPath).toEqual(["Color"]);
  const fixed = generate({types, dataGen: importNames(dataGen, ["Color"])});
  expect(fixed.namedByPath).toEqual([]);
  expect(fixed.warnings).toEqual([]);
  expect(fixed.content).toContain("as Color,");
});

test("adds types to the import", () => {
  expect(importTypes('import type {A} from "./types";\n', ["B"])).toBe('import type {A, B} from "./types";\n');
  expect(importTypes('import type {\n  A,\n} from "./types";\n', ["B"])).toBe('import type {A, B} from "./types";\n');
  expect(importTypes("const x = 1;\n", ["A", "B"])).toBe('import type {A, B} from "./types";\nconst x = 1;\n');
});
