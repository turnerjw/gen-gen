// Compiles the Blood core to WebAssembly: `dist/core.wasm` ships, `src/core.wasm` serves the tests.
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const packageDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const shipped = path.join(packageDir, "dist/core.wasm");
const env = {...process.env};

// Homebrew keeps the Clang that targets WebAssembly, and its linker, off the PATH.
const brewClang = "/opt/homebrew/opt/llvm/bin/clang";
if (!env.BLOOD_CC && fs.existsSync(brewClang)) {
  env.BLOOD_CC = brewClang;
  env.PATH = `/opt/homebrew/opt/lld/bin:${env.PATH}`;
}

fs.mkdirSync(path.dirname(shipped), {recursive: true});
execFileSync(
  "blood",
  ["build", "gengen_wasm.gen_gen_generate", "--cdylib", "--target", "wasm32-unknown-unknown", "--opt", "z", "-o", shipped],
  {cwd: path.join(packageDir, "../../blood"), env, stdio: ["ignore", "inherit", "inherit"]},
);
fs.copyFileSync(shipped, path.join(packageDir, "src/core.wasm"));
