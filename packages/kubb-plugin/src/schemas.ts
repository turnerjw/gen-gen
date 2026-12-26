import {ast} from "kubb/kit";

export type SchemaNode = ast.SchemaNode;
type ObjectNode = ast.ObjectSchemaNode;
type UnionNode = ast.UnionSchemaNode;

const {createSchema} = ast.factory;
const UNKNOWN = createSchema({type: "unknown"});
const NEVER = createSchema({type: "never"});

/**
 * A reference to the function generated for an operation, such as a response that is one of several
 * statuses. Kubb's own references have a `ref`.
 */
export const functionRef = (functionName: string): SchemaNode => createSchema({type: "ref", name: functionName});

export function refKey(node: SchemaNode): string {
  return node.type === "ref" && !node.ref ? `${node.name}()` : (ast.ref.getName(node) ?? "");
}

/** The schemas of one spec, with references followed and `allOf` merged. */
export class Schemas {
  readonly #targets: ReadonlyMap<string, SchemaNode>;
  readonly #typeName: (schemaName: string) => string;
  readonly #resolved = new WeakMap<SchemaNode, SchemaNode>();
  /** How many references the shortest value of each schema follows. Infinity means it has no finite value. */
  readonly #heights = new Map<string, number>();
  readonly #circular: ReadonlySet<string>;

  /** `targets` are keyed by `refKey`. `typeName` gives the TypeScript type of a schema or a named inline enum. */
  constructor(targets: ReadonlyMap<string, SchemaNode>, typeName: (schemaName: string) => string) {
    this.#targets = targets;
    this.#typeName = typeName;
    this.#circular = ast.graph.getCircularNames([...targets].filter(([key]) => !key.endsWith("()")).map(([, schema]) => schema));
    for (let changed = true; changed; ) {
      changed = false;
      for (const [key, schema] of targets) {
        const height = this.#height(schema);
        if (height < (this.#heights.get(key) ?? Infinity)) {
          this.#heights.set(key, height);
          changed = true;
        }
      }
    }
  }

  /** Whether the schema with this name can contain itself. */
  isCircular(name: string): boolean {
    return this.#circular.has(name);
  }

  /** Whether every value of the referenced schema contains another one, so none is finite. */
  isEndless(ref: SchemaNode): boolean {
    const key = refKey(ref);
    return this.#targets.has(key) && !this.#heights.has(key);
  }

  /** The schema a reference or an `allOf` stands for. */
  resolve(node: SchemaNode): SchemaNode {
    let resolved = this.#resolved.get(node);
    if (!resolved) {
      // A reference that leads straight back to itself says nothing about its value.
      this.#resolved.set(node, UNKNOWN);
      resolved = this.#follow(node);
      if (node.nullable && !resolved.nullable) {
        resolved = {...resolved, nullable: true};
      }
      this.#resolved.set(node, resolved);
    }
    return resolved;
  }

  #follow(node: SchemaNode): SchemaNode {
    if (node.type === "ref") {
      // Kubb copies a schema into its references, down to where the schema contains itself. The copy
      // stands in for a schema the plugin's `exclude` left out.
      const target = this.#targets.get(refKey(node)) ?? node.schema;
      return target ? this.resolve(target) : NEVER;
    }
    if (node.type === "intersection") {
      return (node.members ?? []).map((member) => this.resolve(member)).reduce(merge, UNKNOWN);
    }
    return node.type === "not" ? UNKNOWN : node;
  }

  isNullable(node: SchemaNode): boolean {
    const resolved = this.resolve(node);
    return (
      !!resolved.nullable ||
      resolved.type === "null" ||
      (resolved.type === "union" &&
        (resolved.members ?? []).some((member) => {
          const {type, nullable} = this.resolve(member);
          return type === "null" || nullable;
        }))
    );
  }

  /** A union's members that have a value other than null. */
  members(union: UnionNode): SchemaNode[] {
    return (union.members ?? []).filter((member) => !["null", "never"].includes(this.resolve(member).type));
  }

  /** The members whose shortest value is the shortest of the union's. */
  shortest(union: UnionNode): SchemaNode[] {
    const members = this.members(union);
    const heights = members.map((member) => this.#height(member));
    const least = Math.min(...heights);
    return members.filter((_, index) => heights[index] === least);
  }

  #height(node: SchemaNode): number {
    if (this.isNullable(node)) {
      return 0;
    }
    if (node.type === "ref") {
      const key = refKey(node);
      return this.#targets.has(key) ? 1 + (this.#heights.get(key) ?? Infinity) : 0;
    }
    const resolved = this.resolve(node);
    if (resolved.type === "union") {
      return Math.min(...this.members(resolved).map((member) => this.#height(member)));
    }
    return Math.max(0, ...requiredParts(resolved).map((part) => this.#height(part)));
  }

  /** Whether even the shortest value refers to a schema that contains itself. */
  recurses(node: SchemaNode): boolean {
    const resolved = this.resolve(node);
    if (this.isNullable(node) || (node.type !== "ref" && resolved.type === "array" && !resolved.min)) {
      return false;
    }
    return node.type !== "ref" && resolved.type === "union"
      ? this.shortest(resolved).some((member) => this.recurses(member))
      : this.leadsBack(node);
  }

  /** Whether a value that isn't null, empty or cut short refers to a schema that contains itself. */
  leadsBack(node: SchemaNode): boolean {
    if (node.type === "ref") {
      return this.isCircular(refKey(node));
    }
    const resolved = this.resolve(node);
    const parts =
      resolved.type === "union"
        ? this.members(resolved)
        : resolved.type === "array"
          ? (resolved.items ?? [])
          : requiredParts(resolved);
    return parts.some((part) => this.recurses(part));
  }

  /** Whether every value is an object, so overrides can be merged into it. */
  isObject(node: SchemaNode, seen = new Set<SchemaNode>()): boolean {
    const resolved = this.resolve(node);
    if (resolved.type !== "union") {
      return resolved.type === "object";
    }
    if (seen.has(resolved)) {
      return true;
    }
    seen.add(resolved);
    const members = this.members(resolved);
    return members.length > 0 && members.every((member) => this.isObject(member, seen));
  }

  /** Whether any value is an object or a list. */
  isComposite(node: SchemaNode, seen = new Set<SchemaNode>()): boolean {
    const resolved = this.resolve(node);
    if (resolved.type !== "union") {
      return ["object", "array", "tuple"].includes(resolved.type);
    }
    if (seen.has(resolved)) {
      return false;
    }
    seen.add(resolved);
    return this.members(resolved).some((member) => this.isComposite(member, seen));
  }

  /** The name of the TypeScript type, if it has one. */
  typeName(node: SchemaNode): string | undefined {
    if (node.type === "ref") {
      return node.ref ? this.#typeName(refKey(node)) : (node.name ?? undefined);
    }
    return node.type === "enum" && node.name ? this.#typeName(node.name) : undefined;
  }

  /** The type as TypeScript prints it, which is what gen-gen matches override keys on. */
  typeText(node: SchemaNode, nullable = !!node.nullable): string {
    const text = this.typeName(node) ?? this.#inlineTypeText(node);
    return nullable && node.type !== "null" ? `${text} | null` : text;
  }

  #inlineTypeText(node: SchemaNode): string {
    const group = (member: SchemaNode): string => {
      const text = this.typeText(member);
      return /[|&]/.test(text) && !/^[{[]/.test(text) ? `(${text})` : text;
    };
    switch (node.type) {
      case "enum":
        return literals(node).join(" | ");
      case "array":
        return `${group(node.items?.[0] ?? UNKNOWN)}[]`;
      case "tuple":
        return `[${(node.items ?? []).map((item) => this.typeText(item)).join(", ")}]`;
      case "union":
        return (node.members ?? []).map((member) => this.typeText(member)).join(" | ");
      case "intersection":
        return (node.members ?? []).map(group).join(" & ");
      case "object": {
        const properties = node.properties.map(
          ({name, required, schema}) => `${propertyKey(name)}${required ? "" : "?"}: ${this.typeText(schema)};`,
        );
        if (typeof node.additionalProperties === "object") {
          properties.push(`[key: string]: ${this.typeText(node.additionalProperties)};`);
        }
        return properties.length > 0 ? `{ ${properties.join(" ")} }` : "object";
      }
      case "date":
      case "time":
        return node.representation === "date" ? "Date" : "string";
      case "integer":
        return "number";
      case "blob":
        return "Blob";
      case "not":
        return "unknown";
      case "number":
      case "bigint":
      case "boolean":
      case "null":
      case "any":
      case "unknown":
      case "void":
      case "never":
        return node.type;
      default:
        return "string";
    }
  }
}

/** The schemas that every value of an object or list contains a value of. */
function requiredParts(node: SchemaNode): SchemaNode[] {
  if (node.type === "object") {
    return requiredProperties(node).map(({schema}) => schema);
  }
  if (node.type === "tuple") {
    return node.items ?? [];
  }
  return node.type === "array" && node.min ? (node.items ?? []) : [];
}

function requiredProperties(node: ObjectNode): ObjectNode["properties"] {
  return objectProperties(node).filter(({required}) => required);
}

/** The properties to generate, with as many as `minProperties` and `maxProperties` ask for. */
export function objectProperties(node: ObjectNode): ObjectNode["properties"] {
  const {additionalProperties, min = 0, max = Infinity} = node;
  let properties = node.properties;
  if (properties.length > max) {
    const room = max - properties.filter(({required}) => required).length;
    const optional = properties.filter(({required}) => !required).slice(0, Math.max(0, room));
    properties = properties.filter((property) => property.required || optional.includes(property));
  }
  if (additionalProperties === false || node.patternProperties) {
    return properties;
  }
  const names = node.propertyNames?.type === "enum" ? ast.schema.getLiterals(node.propertyNames).map(String) : [];
  const taken = new Set(properties.map(({name}) => name));
  const free = [...names, ...Array.from({length: names.length > 0 ? 0 : min + taken.size}, (_, i) => `key${i + 1}`)]
    .filter((name) => !taken.has(name))
    .slice(0, Math.max(0, min - properties.length));
  const schema = typeof additionalProperties === "object" ? additionalProperties : UNKNOWN;
  return [...properties, ...free.map((name) => ast.factory.createProperty({name, schema, required: true}))];
}

/** An enum's values as JavaScript expressions. */
export function literals(node: SchemaNode): string[] {
  return ast.schema
    .getLiterals(node)
    .filter((value) => value !== null)
    .map((value) => JSON.stringify(value));
}

/** A property name as it is written in an object literal, quoted by gen-gen's rule. */
export function propertyKey(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

/** The schema for values that match both, as well as one schema can say it. */
function merge(a: SchemaNode, b: SchemaNode): SchemaNode {
  if (a.type === "unknown" || a.type === "any") {
    return b;
  }
  if (b.type === "unknown" || b.type === "any") {
    return a;
  }
  const nullable = !!a.nullable && !!b.nullable;
  if (a.type === "union" || b.type === "union") {
    const [union, other] = a.type === "union" ? [a, b] : [b as UnionNode, a];
    const members = (union.members ?? []).map((member) =>
      createSchema({type: "intersection", members: union === a ? [member, other] : [other, member]}),
    );
    return {...union, nullable, members};
  }
  if (a.type === "object" && b.type === "object") {
    return {...mergeObjects(a, b), nullable};
  }
  if (a.type === "enum" && b.type === "enum") {
    const allowed = new Set(ast.schema.getLiterals(b));
    const enumValues = ast.schema.getLiterals(a).filter((value) => allowed.has(value));
    return enumValues.length > 0 ? {...a, nullable, enumValues, namedEnumValues: undefined, name: null} : NEVER;
  }
  if (a.type === "enum" || b.type === "enum") {
    return {...(a.type === "enum" ? a : b), nullable};
  }
  if ((a.primitive ?? a.type) !== (b.primitive ?? b.type) && !(isNumber(a) && isNumber(b))) {
    return NEVER;
  }
  // `string` and `number` say less than `email` and `integer`.
  const [loose, tight] = ["string", "number"].includes(b.type) ? [b, a] : [a, b];
  return {...loose, ...tight, ...limits(a, b), nullable} as SchemaNode;
}

const isNumber = (node: SchemaNode): boolean => ["number", "integer", "bigint"].includes(node.type);

function mergeObjects(a: ObjectNode, b: ObjectNode): ObjectNode {
  const properties = new Map(a.properties.map((property) => [property.name, property]));
  for (const property of b.properties) {
    const other = properties.get(property.name);
    properties.set(
      property.name,
      other
        ? ast.factory.createProperty({
            name: property.name,
            required: other.required || property.required,
            schema: createSchema({type: "intersection", members: [other.schema, property.schema]}),
          })
        : property,
    );
  }
  return {
    ...a,
    ...b,
    ...limits(a, b),
    additionalProperties: b.additionalProperties ?? a.additionalProperties,
    properties: [...properties.values()],
  };
}

function limits(a: SchemaNode, b: SchemaNode): {min?: number; max?: number} {
  const {min: minA, max: maxA} = a as {min?: number; max?: number};
  const {min: minB, max: maxB} = b as {min?: number; max?: number};
  const min = Math.max(minA ?? -Infinity, minB ?? -Infinity);
  const max = Math.min(maxA ?? Infinity, maxB ?? Infinity);
  return {...(min > -Infinity && {min}), ...(max < Infinity && {max})};
}
