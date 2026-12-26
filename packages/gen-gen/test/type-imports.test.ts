import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import fs from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

import {generateDataFile as published} from "gen-gen-published";

import {loadCore} from "../src/core-file";
import {generateSource} from "../src/generate-source";
import {COMPILER_OPTIONS, generateDataFile} from "../src/generator";
import {withWholeInstances} from "./with-whole-instances";

type Files = Record<string, string>;

let root = "";

beforeEach(async () => {
  // Inside the package, so that the generated files find Faker.
  const temp = path.join(import.meta.dir, "../.tmp");
  await fs.mkdir(temp, {recursive: true});
  root = await fs.mkdtemp(path.join(temp, "type-imports-"));
});

afterEach(async () => {
  await fs.rm(root, {recursive: true, force: true});
});

/** Writes files, and links for the values that start with `-> `. */
async function project(name: string, files: Files): Promise<string> {
  const dir = path.join(root, name);
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(dir, file);
    await fs.mkdir(path.dirname(target), {recursive: true});
    if (text.startsWith("-> ")) {
      await fs.symlink(text.slice(3), target);
    } else {
      await fs.writeFile(target, text);
    }
  }
  return dir;
}

function typeErrors(file: string): string[] {
  const program = ts.createProgram([file], COMPILER_OPTIONS);
  return program
    .getSemanticDiagnostics(program.getSourceFile(file))
    .map(({messageText}) => ts.flattenDiagnosticMessageText(messageText, "\n"));
}

const specifiers = (content: string): string[] =>
  [...new Set(Array.from(content.matchAll(/import\("(.*?)"\)/g), ([, specifier]) => specifier!))].sort();

const enumOf = (name: string): string => `export enum ${name} { A = "a", B = "b" }\n`;
const declaredEnum = (name: string): string => `export declare enum ${name} { A = "a", B = "b" }\n`;

/** Every place a type can come from. Only `Order` is imported by `data-gen.ts`. */
const EVERYWHERE: Files = {
  "app/src/gen/data-gen.ts": 'import type {Order} from "./types";\n',
  "app/src/gen/types.ts": `
import type {Parent} from "../../parent";
import type {Other} from "../other dir/other";
import type {Folder} from "../folder";
import type {Shadowed} from "../both/index";
import type {Shadowing} from "../both";
import type {Declared} from "./declared";
import type {Module} from "./module.mjs";
import type {Plain} from "plain";
import type {Mapped} from "mapped";
import type {Sub} from "mapped/sub";
import type {Holder} from "private";
import type {Typed} from "typed";
import type {Linked} from "@acme/linked";
import * as other from "../other dir/other";

${enumOf("Same")}
export type Id = string & {readonly __brand: "Id"};
export interface Order {
  same: Same; id: Id; parent: Parent; other: Other; folder: Folder; shadowed: Shadowed; shadowing: Shadowing;
  declared: Declared; module: Module; plain: Plain; mapped: Mapped; sub: Sub; hidden: Holder["hidden"];
  typed: Typed; linked: Linked;
  list: Same[];
  either: Same | Other | null;
  nested: {deep: {find: (parent: Parent) => Promise<Other>; lookup: Record<string, Other>}};
  /** @gen-gen-ignore */ namespace: typeof other;
}
`,
  "app/parent.ts": enumOf("Parent"),
  "app/src/other dir/other.ts": enumOf("Other"),
  "app/src/folder/index.ts": enumOf("Folder"),
  "app/src/both.ts": enumOf("Shadowing"),
  "app/src/both/index.ts": enumOf("Shadowed"),
  "app/src/gen/declared.d.ts": declaredEnum("Declared"),
  "app/src/gen/module.mts": enumOf("Module"),
  "app/node_modules/plain/package.json": '{"name": "plain", "types": "index.d.ts"}',
  "app/node_modules/plain/index.d.ts": declaredEnum("Plain"),
  "app/node_modules/mapped/package.json":
    '{"name": "mapped", "exports": {".": {"types": "./dist/index.d.mts"}, "./sub": {"types": "./dist/deep/sub.d.ts"}}}',
  "app/node_modules/mapped/dist/index.d.mts": 'export {Mapped} from "./chunk-x1.mjs";\n',
  "app/node_modules/mapped/dist/chunk-x1.d.mts": declaredEnum("Mapped"),
  "app/node_modules/mapped/dist/deep/sub.d.ts": declaredEnum("Sub"),
  "app/node_modules/private/package.json": '{"name": "private", "exports": {".": {"types": "./index.d.ts"}}}',
  "app/node_modules/private/index.d.ts": 'import {Hidden} from "./hidden";\nexport interface Holder { hidden: Hidden }\n',
  "app/node_modules/private/hidden.d.ts": declaredEnum("Hidden"),
  "app/node_modules/@types/typed/package.json": '{"name": "@types/typed", "types": "index.d.ts"}',
  "app/node_modules/@types/typed/index.d.ts": declaredEnum("Typed"),
  "app/node_modules/@acme/linked": "-> ../../../linked",
  "linked/package.json": '{"name": "@acme/linked", "exports": "./src/index.ts"}',
  "linked/src/index.ts": 'export * from "./linked";\n',
  "linked/src/linked.ts": enumOf("Linked"),
};
const INPUT = "app/src/gen/data-gen.ts";

describe("types that data-gen.ts doesn't import", () => {
  test("have the same names in every folder", async () => {
    const [here, there] = [await project("here", EVERYWHERE), await project("over there/deeper", EVERYWHERE)];
    const first = await generateDataFile({cwd: here, input: INPUT});
    const second = await generateDataFile({cwd: there, input: INPUT});
    expect(first.content).toBe(second.content);
    expect(first.content).not.toContain(path.basename(root));
    expect(specifiers(first.content)).toEqual([
      "../../node_modules/private/hidden",
      "../../parent",
      "../both",
      "../both/index",
      "../folder",
      "../other dir/other",
      "./declared",
      "./module.mjs",
      "./types",
      "@acme/linked",
      "mapped",
      "mapped/sub",
      "plain",
      "typed",
    ]);
    expect(typeErrors(first.inputPath)).toEqual([]);
    // The specifiers in the file it just wrote must not change what it writes next.
    expect((await generateDataFile({cwd: here, input: INPUT})).changed).toBe(false);
  });

  test("lose the full paths that older versions wrote", async () => {
    const cwd = await project("old", EVERYWHERE);
    const old = await published({cwd, input: INPUT});
    expect(old.content).toContain(`import("${cwd}/`);
    const {content} = await generateDataFile({cwd, input: INPUT});
    const fresh = await project("fresh", EVERYWHERE);
    expect(content).toBe((await generateDataFile({cwd: fresh, input: INPUT})).content);
  });

  test("have the same names when the folder is reached through a link", async () => {
    const real = await project("real", EVERYWHERE);
    await fs.symlink(real, path.join(root, "link"));
    const {content} = await generateDataFile({cwd: path.join(root, "link"), input: INPUT, write: false});
    expect(content).toBe((await generateDataFile({cwd: real, input: INPUT})).content);
  });

  test("don't depend on the folder the command runs in", async () => {
    const files: Files = {
      "app/package.json": '{"name": "app", "imports": {"#status": "./src/status.ts"}}',
      "app/src/status.ts": enumOf("Status"),
      "app/test/types.ts": 'import type {Status} from "#status";\nexport interface A { status: Status }\n',
      "app/test/data-gen.ts": 'import type {A} from "./types";\n',
    };
    const cwd = await project("imports", files);
    const program = (directory: string) => {
      const input = path.join(cwd, "app/test/data-gen.ts");
      const host = {...ts.createCompilerHost(COMPILER_OPTIONS), getCurrentDirectory: () => directory};
      return generateSource({
        core: loadCore(),
        program: ts.createProgram([input], COMPILER_OPTIONS, host),
        inputPath: input,
        source: files["app/test/data-gen.ts"]!,
      });
    };
    const fromRoot = program(cwd);
    expect(specifiers(fromRoot.content)).toEqual(["../src/status"]);
    expect(program(path.join(cwd, "app/test"))).toEqual(fromRoot);
  });

  test("end in .js where data-gen.ts writes that", async () => {
    const cwd = await project("js", {
      "data-gen.ts": 'import type {A} from "./types.js";\n',
      "types.ts": 'import type {Other} from "./other/index.js";\nexport enum Same { A }\nexport interface A { same: Same; other: Other }\n',
      "other/index.ts": enumOf("Other"),
    });
    const {content, inputPath} = await generateDataFile({cwd});
    expect(specifiers(content)).toEqual(["./other/index.js", "./types.js"]);
    expect(typeErrors(inputPath)).toEqual([]);
  });

  test("can come from a .tsx file, if the program reads those", async () => {
    const cwd = await project("tsx", {
      "data-gen.ts": 'import type {A} from "./types";\n',
      "types.ts": 'import type {Size} from "./button";\nexport interface A { size: Size }\n',
      "button.tsx": enumOf("Size"),
    });
    const options = {...COMPILER_OPTIONS, jsx: ts.JsxEmit.Preserve};
    const input = path.join(cwd, "data-gen.ts");
    const languageService = {getProgram: () => ts.createProgram([input], options)};
    expect(specifiers((await generateDataFile({cwd, languageService})).content)).toEqual(["./button"]);
    expect(ts.createProgram([input], options).getSemanticDiagnostics()).toEqual([]);
  });

  test("have no path in warnings, and match overrides, filters and strategies", async () => {
    const cwd = await project("matching", {
      "types.ts": `
${enumOf("Status")}${enumOf("Kind")}${enumOf("Level")}
export interface Box<T> { value: T }
export interface Ticket { status: Status; kind: Kind; level: Level; box: Box<string> }
`,
      "data-gen.ts": `
import type {Ticket} from "./types";
type ConcreteGenerics = [import("./types").Box<string>];
type IncludeGenerators = [Ticket, import("./types").Box<string>];
const FakerOverrides = {
  'import("./types").Status': () => "from override",
  'import("./types").Knd': () => "typo",
} as const;
const FakerStrategy = (ctx) => ctx.typeText === 'import("./types").Kind' ? () => "from strategy" : undefined;
`,
    });
    const {content, warnings} = await generateDataFile({cwd, write: false});
    expect(content).toContain('status: "from override",');
    expect(content).toContain('kind: "from strategy",');
    expect(content).toContain('level: faker.helpers.arrayElement(["a", "b"]) as import("./types").Level,');
    expect(content).toMatch(/box: generate\w+\(\),/);
    expect(content).not.toContain(root);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^Unused faker overrides: import\("\.\/types"\)\.Knd\. Did you mean '.*'\?$/);
    expect(warnings[0]).not.toContain(root);
  });

  test("stay as they were if nothing exports them", async () => {
    const cwd = await project("unexported", {
      "types.ts": 'enum Hidden { A = "a" }\nexport interface A { hidden: Hidden; nested: {list: Hidden[]} }\n',
      // With deep merge, the types of overrides differ from 0.2.0's.
      "data-gen.ts": 'import type {A} from "./types";\nconst GenGenConfig = { deepMerge: false } as const;\n',
    });
    const {content} = await generateDataFile({cwd, write: false});
    expect(content).toContain('hidden: "a" as Hidden,');
    expect(content).toBe(withWholeInstances((await published({cwd, write: false})).content, content));
  });

  test("keep text that only looks like an import", async () => {
    const cwd = await project("literal", {
      "types.ts": `
export enum Status { A }
export interface A { text: 'import("/a/b").C'; mixed: {text: 'import("/a/b").C'; code: \`import("/a/b/index")\${string}\`; status: Status} & {x: 1} }
`,
      "data-gen.ts": 'import type {A} from "./types";\nconst FakerStrategy = (ctx) => ctx.path === "mixed" ? JSON.stringify(ctx.typeText) : undefined;\n',
    });
    const {content} = await generateDataFile({cwd, write: false});
    expect(content).toContain(
      `mixed: ${JSON.stringify('{ text: "import(\\"/a/b\\").C"; code: `import("/a/b/index")${string}`; status: import("./types").Status; } & { x: 1; }')},`,
    );
  });
});

/** Generates a project that only exists in memory. TypeScript writes Windows paths with slashes. */
function generateInMemory(files: Files, inputPath: string, caseSensitive: boolean): string {
  const canonical = (file: string): string => (caseSensitive ? file : file.toLowerCase());
  const texts = new Map(Object.entries(files).map(([file, text]) => [canonical(file), text]));
  const host: ts.CompilerHost = {
    fileExists: (file) => texts.has(canonical(file)),
    readFile: (file) => texts.get(canonical(file)),
    getSourceFile(file, options) {
      const text = texts.get(canonical(file));
      return text === undefined ? undefined : ts.createSourceFile(file, text, options);
    },
    getDefaultLibFileName: () => "lib.d.ts",
    getCurrentDirectory: () => path.win32.dirname(inputPath),
    getCanonicalFileName: canonical,
    useCaseSensitiveFileNames: () => caseSensitive,
    getNewLine: () => "\n",
    writeFile: () => {},
  };
  const program = ts.createProgram([inputPath], COMPILER_OPTIONS, host);
  const source = program.getSourceFile(inputPath)!.text;
  return generateSource({core: loadCore(), program, inputPath, source}).content;
}

test("Windows paths give the same file as any other", () => {
  const files = Object.entries(EVERYWHERE).filter(([file]) => !file.includes("linked"));
  const under = (folder: string): Files => Object.fromEntries(files.map(([file, text]) => [folder + file, text]));

  const posix = generateInMemory(under("/home/me/"), `/home/me/${INPUT}`, true);
  expect(specifiers(posix)).toContain("../other dir/other");
  expect(specifiers(posix)).toContain("mapped/sub");
  const input = INPUT.replaceAll("/", "\\");
  expect(generateInMemory(under("C:/Users/Me/My Project/"), `C:\\Users\\Me\\My Project\\${input}`, false)).toBe(posix);
  // A network share, and a drive letter in another case than the files'.
  expect(generateInMemory(under("//server/share/"), `\\\\server\\share\\${input}`, false)).toBe(posix);
  expect(generateInMemory(under("D:/"), `d:\\${input}`, false)).toBe(posix);
});
