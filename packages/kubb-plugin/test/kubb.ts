import fs from "node:fs";
import path from "node:path";

import {adapterOas, type AdapterOasOptions} from "@kubb/adapter-oas";
import {pluginTs, type PluginTs} from "@kubb/plugin-ts";
import {createKubb} from "kubb";
import ts from "typescript";

import {pluginGenGen, type PluginGenGenOptions} from "../src/index.js";

const PACKAGE = path.resolve(import.meta.dir, "..");

export interface Generated {
  /** The folder of the generated code, inside the package so that its imports resolve. */
  dir: string;
  warnings: string[];
  read(file: string): string;
}

/** Runs a real Kubb build. `input` is a fixture's file name or a spec. */
export async function generate(
  name: string,
  input: string | object,
  options: PluginGenGenOptions = {},
  tsOptions: PluginTs["options"] = {},
  adapterOptions: AdapterOasOptions = {},
): Promise<Generated> {
  const dir = path.join(PACKAGE, "out", name);
  fs.rmSync(dir, {recursive: true, force: true});
  const kubb = createKubb({
    root: PACKAGE,
    input: typeof input === "string" ? path.resolve(PACKAGE, "test/fixtures", input) : JSON.stringify(input),
    output: {path: dir},
    adapter: adapterOas(adapterOptions),
    plugins: [pluginTs(tsOptions), pluginGenGen(options)],
  });
  const {diagnostics} = await kubb.build();
  return {
    dir,
    warnings: diagnostics.filter(({severity}) => severity !== "info").map(({message}) => message),
    read: (file) => fs.readFileSync(path.join(dir, file), "utf8"),
  };
}

/** Type-checks the generated code as a strict project would. */
export function typeErrors(dir: string, extra: Record<string, string> = {}): string[] {
  for (const [file, text] of Object.entries(extra)) {
    fs.writeFileSync(path.join(dir, file), text);
  }
  const {options} = ts.parseJsonConfigFileContent(
    ts.readConfigFile(path.join(PACKAGE, "test/fixtures/tsconfig.json"), ts.sys.readFile).config,
    ts.sys,
    dir,
  );
  const files = fs.readdirSync(dir, {recursive: true, encoding: "utf8"}).filter((file) => file.endsWith(".ts"));
  const program = ts.createProgram(files.map((file) => path.join(dir, file)), options);
  return ts
    .getPreEmitDiagnostics(program)
    .map(({file, messageText}) => `${path.relative(dir, file?.fileName ?? "")}: ${ts.flattenDiagnosticMessageText(messageText, "\n")}`);
}
