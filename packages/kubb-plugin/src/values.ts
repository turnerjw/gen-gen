import {runCore, type Rule} from "@trnr/gen-gen/internal";

import {overrideRule, type FakerOverride} from "./rules.js";
import {SchemaReader, holesIn, rootPiece, withoutTags, type FakerStrategy, type Piece} from "./schema-reader.js";
import {propertyKey, type SchemaNode, type Schemas} from "./schemas.js";

export interface ValueRequest {
  typeName: string;
  schema: SchemaNode;
  /** Whether it belongs to a schema that contains itself. */
  circular: boolean;
}

export interface ValueOptions {
  schemas: Schemas;
  /** The function that generates a schema, by its `refKey`. */
  functionName: (refKey: string) => string | undefined;
  overrides: Record<string, FakerOverride>;
  strategy: FakerStrategy | undefined;
  deepMerge: boolean;
  omitOptional: boolean;
}

export interface Values {
  /** An expression for each request, in order. */
  expressions: string[];
  /** The types and functions behind overrides, which every generated file shares. */
  runtime: string;
  warnings: string[];
}

const MARKER = "Generated below - DO NOT EDIT";
const VALUE_END = ";\n  const generate = __genGenCreateHelper(base);";

/**
 * Has gen-gen's core write a value for each request.
 *
 * All of them go in one run, so an override counts as unused only if nothing in the spec matches it.
 * The run repeats while the values have holes, with the holes as further pieces.
 */
export function writeValues(requests: ValueRequest[], options: ValueOptions): Values {
  const pieces: Piece[] = requests.map(({typeName, schema, circular}) =>
    rootPiece(typeName, schema, circular, options.schemas.isObject(schema)),
  );
  const pieceOfHole = new Map<string, number>();
  const answers = new Map<string, Rule | undefined>();
  const warnings = new Set<string>();
  const overrides = Object.entries(options.overrides).map(([sourceKey, override]) => ({
    sourceKey,
    rule: overrideRule(sourceKey, override),
  }));

  for (;;) {
    const reader = new SchemaReader({
      pieces,
      schemas: options.schemas,
      strategy: options.strategy,
      functionName: options.functionName,
      warn: (message) => warnings.add(message),
      answers,
    });
    const targets = pieces.map((_, index) => reader.target(index));
    const {content, warnings: unused} = runCore(
      {
        source: "",
        marker: MARKER,
        targets: targets.map(({typeText, ty}) => ({functionName: "value", typeText, ty})),
        include: [],
        exclude: [],
        overrides,
        hasStrategy: options.strategy !== undefined,
        deepMerge: options.deepMerge,
        omitOptional: options.omitOptional,
        warnIndexSignatures: false,
      },
      reader,
    );
    const texts = takeValues(content, targets);

    const count = pieces.length;
    for (const hole of texts.flatMap(holesIn)) {
      if (!pieceOfHole.has(hole)) {
        pieceOfHole.set(hole, pieces.push(reader.holes.get(hole)!) - 1);
      }
    }
    if (pieces.length === count) {
      const fill = (text: string): string => fillHoles(text, (hole) => fill(texts[pieceOfHole.get(hole)!]!));
      return {
        expressions: requests.map((_, index) => fill(texts[index]!)),
        runtime: takeRuntime(content),
        warnings: [...unused.map(withoutTags), ...warnings],
      };
    }
  }
}

/** The value of each target in the core's output, which has a function per target around it. */
function takeValues(content: string, targets: {typeText: string; names: string[]}[]): string[] {
  let from = 0;
  return targets.map(({typeText, names}) => {
    const open = names.map((name, level) => `{\n${"  ".repeat(level + 2)}${propertyKey(name)}: `);
    const close = names.map((_, level) => `,\n${"  ".repeat(level + 1)}}`).reverse();
    const start = `const base: ${typeText} = ${open.join("")}`;
    const end = close.join("") + VALUE_END;
    const startAt = content.indexOf(start, from);
    const endAt = content.indexOf(end, startAt);
    if (startAt < 0 || endAt < 0) {
      throw new Error(`gen-gen's core wrote no value for ${withoutTags(typeText)}.`);
    }
    from = endAt;
    const indentation = "  ".repeat(names.length + 1);
    return content.slice(startAt + start.length, endAt).replaceAll(`\n${indentation}`, "\n");
  });
}

function fillHoles(text: string, valueOf: (hole: string) => string): string {
  return text
    .split("\n")
    .map((line) => {
      const indentation = /^ */.exec(line)![0];
      return line.replace(/(=> )?(__genGenHole_\d+_\d+_)/g, (_, arrow: string | undefined, hole: string) => {
        const value = valueOf(hole).replaceAll("\n", `\n${indentation}`);
        return arrow ? arrow + (value.startsWith("{") ? `(${value})` : value) : value;
      });
    })
    .join("\n");
}

/** What the core writes ahead of the functions, with the override paths of the real types. */
function takeRuntime(content: string): string {
  const start = content.indexOf("export type FakerOverridePaths");
  const end = content.indexOf("\n\nexport type ValueCallbackParam");
  const runtime = content.slice(start, end < 0 ? undefined : end).trimEnd();
  const rest = runtime.slice(runtime.indexOf("\n\nexport type TypedFakerOverrides"));

  const paths = new Set(
    Array.from(runtime.slice(0, -rest.length).matchAll(/^ {2}\| (".*")$/gm), ([, path]) => withoutTags(JSON.parse(path!) as string)),
  );
  // The value of a function that doesn't return an object has no name of its own.
  const named = [...paths].filter((path) => !path.endsWith(".")).sort();
  const union = named.length > 0 ? `\n${named.map((path) => `  | ${JSON.stringify(path)}`).join("\n")}\n;` : " never;";
  return `export type FakerOverridePaths =${union}${rest}`;
}
