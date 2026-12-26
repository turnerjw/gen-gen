import fs from "node:fs";

let compiled: WebAssembly.Module | undefined;

/** The core that ships next to this file. It is apart from `core.ts` because browsers can't read files. */
export function loadCore(): WebAssembly.Module {
  compiled ??= new WebAssembly.Module(fs.readFileSync(new URL("./core.wasm", import.meta.url)));
  return compiled;
}
