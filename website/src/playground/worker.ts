import coreUrl from "@gen-gen/core.wasm?url";

import {createGenerate, type Generate, type PlaygroundInput, type PlaygroundResult} from "./generate";

/**
 * TypeScript and the core run here, off the main thread, so typing stays smooth. Only the
 * playground page starts this worker, so no other page downloads TypeScript.
 */
export type WorkerRequest = PlaygroundInput & {id: number};
export type WorkerResponse =
  | {id: number; result: PlaygroundResult}
  | {id: number; failure: string};

// Everything `lib.esnext.full.d.ts` refers to, which is what the CLI loads.
const libFiles = import.meta.glob<string>(
  ["/node_modules/typescript/lib/lib.*.d.ts", "!**/lib.webworker{,.iterable,.asynciterable}.d.ts"],
  {query: "?raw", import: "default", eager: true},
);

async function load(): Promise<Generate> {
  const response = await fetch(coreUrl);
  if (!response.ok) {
    throw new Error(`Couldn't download the gen-gen core (HTTP ${response.status}).`);
  }
  const core = await WebAssembly.compile(await response.arrayBuffer());
  const libs = Object.fromEntries(
    Object.entries(libFiles).map(([path, text]) => [path.slice(path.lastIndexOf("/") + 1), text]),
  );
  return createGenerate(core, libs);
}

const ready = load();
// A failed download is reported with the first request.
ready.catch(() => {});

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const {id, ...input} = event.data;
  let response: WorkerResponse;
  try {
    const generate = await ready;
    response = {id, result: generate(input)};
  } catch (error) {
    response = {id, failure: error instanceof Error ? error.message : String(error)};
  }
  self.postMessage(response);
};
