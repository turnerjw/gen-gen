/** Text operations on the playground's `data-gen.ts`. */

const TYPES_IMPORT = /^import type \{([^}]*)\} from (["'])\.\/types\2;?/m;

/** Adds names to the `./types` import, or adds the import if there is none. */
export function importTypes(dataGen: string, names: string[]): string {
  const match = TYPES_IMPORT.exec(dataGen);
  if (!match) {
    return `import type {${names.join(", ")}} from "./types";\n${dataGen}`;
  }
  const present = match[1]!.split(",").map((name) => name.trim()).filter(Boolean);
  const line = `import type {${[...present, ...names].join(", ")}} from "./types";`;
  return dataGen.slice(0, match.index) + line + dataGen.slice(match.index + match[0].length);
}

/**
 * Makes names available without asking for generators. gen-gen only looks at `import type`, and
 * warns when it finds an enum or a branded string there.
 */
export function importNames(dataGen: string, names: string[]): string {
  return `import {${names.join(", ")}} from "./types";\n${dataGen}`;
}

export interface SplitOutput {
  before: string;
  /** The helper types and functions that gen-gen writes above the generators. */
  helpers: string;
  generators: string;
}

/** Finds the helpers in generated code, so the page can fold them. */
export function splitOutput(content: string): SplitOutput | null {
  const start = content.indexOf("export type FakerOverridePaths =");
  const length = start < 0 ? -1 : content.slice(start).search(/^export type Generate\w*CallbackParam = /m);
  if (length < 0) {
    return null;
  }
  return {
    before: content.slice(0, start),
    helpers: content.slice(start, start + length),
    generators: content.slice(start + length),
  };
}
