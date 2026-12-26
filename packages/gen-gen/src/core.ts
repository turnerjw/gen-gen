import fs from "node:fs";

/**
 * The host side of `blood/wasm/wasm.blood`. These types mirror `blood/core/types.blood`, which
 * documents them.
 */
export type Primitive = "string" | "number" | "boolean" | "bigint";

export type Shape =
  | { kind: "branded"; base: Primitive }
  | { kind: "enum"; values: string[] }
  | { kind: "literal"; of: Primitive; value: string }
  | { kind: "primitive"; of: Primitive }
  | { kind: "union"; members: Member[] }
  | { kind: "array"; item?: number }
  | { kind: "null" | "undefined" | "date" | "any" | "unknown" | "object" | "opaque" };

export type Member =
  | { kind: "null" | "undefined" }
  | { kind: "literal"; of: Primitive; value: string; ty: number }
  | { kind: "other"; ty: number };

export interface TypeDescription {
  text: string;
  alias?: string;
  shape: Shape;
}

export interface PropertyDescription {
  name: string;
  ty: number;
  declared?: string;
  optional: boolean;
  ignored: boolean;
}

export interface MembersDescription {
  properties: PropertyDescription[];
  string_index: boolean;
  number_index: boolean;
}

export interface Site {
  rootTypeText: string;
  propertyPath: string[];
  typeText: string;
  aliasTypeText?: string | null;
  declaredTypeText?: string | null;
}

export interface Rule {
  expression: string;
  invokeMode: "raw" | "call" | "callWithFaker";
}

export interface CoreHost {
  describe(id: number): TypeDescription;
  members(id: number): MembersDescription;
  strategy(site: Site): Rule | undefined;
}

export interface CoreRequest {
  source: string;
  marker: string;
  targets: { functionName: string; typeText: string; ty: number }[];
  include: string[];
  exclude: string[];
  overrides: { sourceKey: string; rule: Rule }[];
  hasStrategy: boolean;
  deepMerge: boolean;
  omitOptional: boolean;
  warnIndexSignatures: boolean;
}

export interface CoreResponse {
  content: string;
  warnings: string[];
}

interface CoreExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(size: number, align: number): number;
  gen_gen_generate(pointer: number, length: number): number;
}

let compiled: WebAssembly.Module | undefined;

function loadModule(): WebAssembly.Module {
  compiled ??= new WebAssembly.Module(fs.readFileSync(new URL("./core.wasm", import.meta.url)));
  return compiled;
}

/** Each call gets its own instance, so an error thrown by a user's strategy can't corrupt the next. */
export function runCore(request: CoreRequest, host: CoreHost, module = loadModule()): CoreResponse {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", {ignoreBOM: true});
  let answer: Uint8Array = new Uint8Array();
  let finished = "";

  const view = (pointer: number, length: number): Uint8Array =>
    new Uint8Array(core.memory.buffer, pointer >>> 0, length >>> 0);
  const read = (pointer: number, length: number): string => decoder.decode(view(pointer, length));
  const reply = (value: unknown): number => {
    answer = encoder.encode(JSON.stringify(value));
    return answer.length;
  };

  const instance = new WebAssembly.Instance(module, {
    env: {
      gen_gen_describe: (id: number) => reply(host.describe(id)),
      gen_gen_members: (id: number) => reply(host.members(id)),
      gen_gen_strategy: (pointer: number, length: number) =>
        reply(host.strategy(JSON.parse(read(pointer, length)) as Site) ?? null),
      gen_gen_lower: (pointer: number, length: number) => reply(read(pointer, length).toLowerCase()),
      gen_gen_take: (pointer: number, length: number) => view(pointer, length).set(answer),
      gen_gen_finish: (pointer: number, length: number) => {
        finished = read(pointer, length);
      },
    },
  });
  const core = instance.exports as unknown as CoreExports;
  core.__wasm_call_ctors();

  const input = encoder.encode(JSON.stringify(request));
  const pointer = core.blood_alloc(input.length, 16);
  if (pointer === 0) {
    throw new Error("gen-gen core ran out of memory.");
  }
  view(pointer, input.length).set(input);

  if (core.gen_gen_generate(pointer, input.length) !== 0) {
    throw new Error(`gen-gen core rejected its input: ${finished}`);
  }
  return JSON.parse(finished) as CoreResponse;
}
