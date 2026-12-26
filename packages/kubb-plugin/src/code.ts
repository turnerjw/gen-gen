import type {Unit} from "./operations.js";
import type {SchemaNode, Schemas} from "./schemas.js";

/** Functions the plugin adds to gen-gen's own helpers, by name. Only the ones in use are written. */
const EXTRA_HELPERS: Record<string, string> = {
  __genGenNested: `let __genGenDepth = 0;

/** Ends schemas that contain themselves: \`value\` may hold one more level, and \`end\` holds none. */
export function __genGenNested<T, E>(value: () => T, end: () => E): T | E {
  if (__genGenDepth > 0) {
    return end();
  }
  __genGenDepth++;
  try {
    return value();
  } finally {
    __genGenDepth--;
  }
}`,
  __genGenOmit: `export function __genGenOmit<T extends object, K extends string>(value: T, keys: readonly K[]): Omit<T, K> {
  const omitted: readonly string[] = keys;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !omitted.includes(key))) as Omit<T, K>;
}`,
  __genGenVariant: `/** Picks the variant that the overrides ask for by its discriminator, or any variant. */
export function __genGenVariant<T extends readonly (() => object)[]>(overrides: unknown, key: string, variants: T): ReturnType<T[number]> {
  const wanted: unknown = typeof overrides === "object" && overrides !== null ? Reflect.get(overrides, key) : undefined;
  const values = faker.helpers.shuffle(variants).map((variant) => variant());
  return (values.find((value) => wanted !== undefined && Reflect.get(value, key) === wanted) ?? values[0]) as ReturnType<T[number]>;
}`,
};

const HELPER_NAMES = ["GenGenOverrides", "__genGenCreateHelper", ...Object.keys(EXTRA_HELPERS)];

/** The file that all others import: gen-gen's types and functions, exported, and the extra ones in use. */
export function helpersCode(runtime: string, code: string, omitOptional: boolean): string {
  // The plugin gives objects a value even where they may be null or missing, so overrides can merge into them.
  const exported = runtime
    .replace(/^(?=type GenGen|function __genGenCreateHelper)/gm, "export ")
    .replaceAll("__GenGenPartialOf<T[K]>", omitOptional ? "__GenGenPartialOf<Exclude<T[K], null>>" : "__GenGenPartialOf<NonNullable<T[K]>>");
  // Like a date, a file is one value and not an object to merge overrides into.
  const base = code.includes("new Blob(")
    ? exported
        .replace("T extends Date\n", "T extends Date | Blob\n")
        .replace("!(value instanceof Date)", "!(value instanceof Date) && !(value instanceof Blob)")
    : exported;
  // The core writes this function even when objects are merged one level deep.
  const used = base.includes("return __genGenMergeDeep(base,")
    ? base
    : base.replace(/^function __genGenMergeDeep.*?^}\n\n/ms, "");
  const extra = Object.entries(EXTRA_HELPERS).filter(([name]) => code.includes(`${name}(`));
  return [used, ...extra.map(([, text]) => text)].join("\n\n");
}

export const helpersIn = (code: string): string[] => HELPER_NAMES.filter((name) => identifiers(code).has(name));

export const usesFaker = (code: string): boolean => identifiers(code).has("faker");

export const identifiers = (code: string): Set<string> => new Set(code.match(/[\w$]+/g));

/** The function for a unit. `reuse` is the function that already generates the same schema. */
export function functionCode(unit: Unit, schema: SchemaNode, value: string, schemas: Schemas, reuse?: string): string {
  const {functionName, typeName, omit = [], optional} = unit;
  const omits = omit.length > 0 && isWhole(schema, schemas);
  const nullable = schemas.isNullable(schema);
  const indented = value.replaceAll("\n", "\n  ");

  if (schemas.isObject(schema)) {
    const type = nullable || optional ? `NonNullable<${typeName}>` : typeName;
    const base = omits ? `__genGenOmit(${indented}, ${JSON.stringify(omit)})` : indented;
    const body =
      reuse && !omits
        ? `  return ${reuse}(overrides);`
        : `  const base: ${type} = ${base};\n  return __genGenCreateHelper<${type}>(base)(overrides);`;
    return `export function ${functionName}(overrides?: GenGenOverrides<${type}>): ${type} {\n${body}\n}`;
  }

  const kind = schemas.resolve(schema).type;
  const type = optional ? `Exclude<${typeName}, undefined>` : typeName;
  const generated =
    nullable || kind === "any" || kind === "unknown"
      ? `override !== undefined ? override : ${indented}`
      : `override ?? ${indented}`;
  const body = kind === "void" ? "override" : generated;
  return `export function ${functionName}(override?: ${type}): ${type} {\n  return ${body};\n}`;
}

/** The schema of a unit without the properties its type leaves out, if they can be taken out of it. */
export function withoutOmitted({schema, omit = []}: Unit, schemas: Schemas): SchemaNode {
  const resolved = schemas.resolve(schema);
  return omit.length === 0 || isWhole(schema, schemas) || resolved.type !== "object"
    ? schema
    : {...resolved, properties: resolved.properties.filter(({name}) => !omit.includes(name))};
}

/** Whether another function generates the schema, or it is a choice, so properties go only from its result. */
const isWhole = (schema: SchemaNode, schemas: Schemas): boolean =>
  schema.type === "ref" || schemas.resolve(schema).type !== "object";
