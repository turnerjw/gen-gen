import type {
  CoreHost,
  FakerStrategyContext,
  FakerStrategyResult,
  MembersDescription,
  Rule,
  Shape,
  TypeDescription,
} from "@trnr/gen-gen/internal";
import {ast} from "kubb/kit";

import {strategyRule} from "./rules.js";
import {scalarExpression} from "./scalars.js";
import {literals, objectProperties, refKey, type SchemaNode, type Schemas} from "./schemas.js";

export type FakerStrategy = (
  context: FakerStrategyContext & {
    /**
     * The schema of the value, with its `format`, `examples`, `extensions` and limits. References are
     * followed and `allOf` is merged.
     */
    schema: SchemaNode;
  },
) => FakerStrategyResult | undefined;

/** A place in the generated code that needs a value. */
interface Site {
  schema: SchemaNode;
  path: string[];
  /** How deep the core is when it writes this value. */
  depth: number;
  optional?: boolean;
  /** The value of the whole function, so its `overrides` parameter is in scope. */
  root?: boolean;
  /** `null` is already dealt with. */
  present?: boolean;
  /** The way out of a schema that contains itself is already dealt with. */
  bounded?: boolean;
  /** The strategy already passed on this very value. */
  asked?: boolean;
  /** Inside a schema that contains itself and has no function, so its values have to end here. */
  inlined?: boolean;
}

/** One value for the core to write: the value of a function, or a part of one. */
export interface Piece {
  /** The type name that override paths start with. */
  typeName: string;
  /** Whether it belongs to a schema that contains itself. */
  circular: boolean;
  site: Site;
}

/** The core writes `{}` for objects nested deeper than this, so those become pieces of their own. */
const MAX_DEPTH = 8;

const HOLE = /__genGenHole_\d+_\d+_/g;

/**
 * Whitespace that tells names apart. gen-gen ignores whitespace when it matches overrides, so a tagged
 * name still matches the key without it.
 */
const TAG = "\u205f";
const TAGS = /\u205f[\u2000-\u2007]*/g;
const tag = (id: number): string => TAG + id.toString(8).replace(/\d/g, (digit) => String.fromCharCode(0x2000 + Number(digit)));

export const withoutTags = (text: string): string => text.replace(TAGS, "");

export function rootPiece(typeName: string, schema: SchemaNode, circular: boolean, isObject: boolean): Piece {
  return {typeName, circular, site: {schema, path: [], depth: 0, root: true, present: isObject}};
}

type Entry =
  | {kind: "site"; site: Site; piece: number}
  /** An object the core writes only to reach the value inside it. */
  | {kind: "frame"; members: () => MembersDescription["properties"]};

/**
 * Describes schemas to gen-gen's core, as gen-gen's own `TypeReader` describes TypeScript types.
 *
 * The core writes objects, unions and lists, and applies overrides and the strategy at each value.
 * What only a schema knows, such as a format or a list's length, goes to the core as an expression.
 * Where such an expression needs a value inside it, it holds a hole, which is a piece for a later run.
 */
export class SchemaReader implements CoreHost {
  readonly #pieces: readonly Piece[];
  readonly #schemas: Schemas;
  readonly #strategy: FakerStrategy | undefined;
  readonly #functionName: (schemaName: string) => string | undefined;
  readonly #warn: (message: string) => void;
  /** Kept between runs, so a strategy that isn't pure can't change the pieces from run to run. */
  readonly #answers: Map<string, Rule | undefined>;
  readonly #entries: Entry[] = [];
  readonly #counts = new Map<number, number>();
  #asking: {site: Site; piece: number; description: TypeDescription} | undefined;

  readonly holes = new Map<string, Piece>();

  constructor(options: {
    pieces: readonly Piece[];
    schemas: Schemas;
    strategy: FakerStrategy | undefined;
    functionName: (refKey: string) => string | undefined;
    warn: (message: string) => void;
    answers: Map<string, Rule | undefined>;
  }) {
    this.#pieces = options.pieces;
    this.#schemas = options.schemas;
    this.#strategy = options.strategy;
    this.#functionName = options.functionName;
    this.#warn = options.warn;
    this.#answers = options.answers;
  }

  /** The object the core writes for a piece, and the property names that lead to the value in it. */
  target(piece: number): {typeText: string; ty: number; names: string[]} {
    const {typeName, site} = this.#pieces[piece]!;
    const typeText = typeName + tag(piece);
    if (this.#isRootObject(site)) {
      return {typeText, ty: this.#frame(() => this.#properties({...site, depth: 0}, piece)), names: []};
    }
    // The core matches overrides on the joined path and its last name, so two names are enough.
    const last = site.path.at(-1) ?? TAG;
    const names = site.path.length > 1 ? [site.path.slice(0, -1).join("."), last] : [last];
    const ty = names.reduceRight(
      (inner, name) => this.#frame(() => [{name, ty: inner, optional: false, ignored: false}]),
      this.#id({...site, depth: 2 * names.length}, piece),
    );
    return {typeText, ty, names};
  }

  describe(id: number): TypeDescription {
    const entry = this.#entries[id]!;
    if (entry.kind === "frame") {
      this.#asking = undefined;
      return {text: tag(id), shape: {kind: "object"}};
    }
    const {site, piece} = entry;
    const text = this.#schemas.typeText(site.schema, !site.present && this.#schemas.isNullable(site.schema));
    const description: TypeDescription = {
      // The core stops when a type's text turns up inside itself. Tags keep that to the reader.
      text: this.#schemas.isComposite(site.schema) ? text + tag(id) : text,
      alias: this.#schemas.typeName(site.schema),
      shape: this.#shape(site, piece),
    };
    this.#asking = {site, piece, description};
    return description;
  }

  members(id: number): MembersDescription {
    const entry = this.#entries[id]!;
    const properties = entry.kind === "frame" ? entry.members() : this.#properties(entry.site, entry.piece);
    return {properties, string_index: false, number_index: false};
  }

  /** The core asks about a value right after it has the value's type described. */
  strategy(): Rule | undefined {
    const strategy = this.#strategy;
    if (!strategy || !this.#asking || this.#asking.site.asked) {
      return undefined;
    }
    const {site, piece, description} = this.#asking;
    const key = `${piece}:${this.#count(piece)}`;
    if (!this.#answers.has(key)) {
      const {typeName} = this.#pieces[piece]!;
      const typeText = withoutTags(description.text);
      const answer = strategy({
        rootTypeText: typeName,
        propertyPath: site.path,
        propertyName: site.path.at(-1),
        path: site.path.join("."),
        typeText,
        aliasTypeText: description.alias,
        declaredTypeText: typeText,
        schema: this.#schemas.resolve(site.schema),
      });
      this.#answers.set(key, answer ? strategyRule([typeName, ...site.path].join("."), answer) : undefined);
    }
    return this.#answers.get(key);
  }

  #id(site: Site, piece: number): number {
    return this.#entries.push({kind: "site", site, piece}) - 1;
  }

  #frame(members: () => MembersDescription["properties"]): number {
    return this.#entries.push({kind: "frame", members}) - 1;
  }

  #count(piece: number): number {
    const count = this.#counts.get(piece) ?? 0;
    this.#counts.set(piece, count + 1);
    return count;
  }

  /** A placeholder for a value that the core writes in the next run. */
  #hole(site: Site, piece: number): string {
    const hole = `__genGenHole_${piece}_${this.#count(piece)}_`;
    this.holes.set(hole, {...this.#pieces[piece]!, site});
    return hole;
  }

  #isRootObject(site: Site): boolean {
    return site.path.length === 0 && this.#schemas.resolve(site.schema).type === "object" && !this.#functionOf(site.schema);
  }

  /** The function that generates a schema, if the schema is a reference to one. */
  #functionOf(schema: SchemaNode): string | undefined {
    return schema.type === "ref" ? this.#functionName(refKey(schema)) : undefined;
  }

  /** A value inside a list or a union, which has the path of the whole. */
  #part({schema: whole, path, depth, inlined}: Site, schema: SchemaNode): Site {
    const entersCircular = whole.type === "ref" && !this.#functionOf(whole) && this.#schemas.isCircular(refKey(whole));
    return {schema, path, depth: depth + 1, inlined: inlined || entersCircular};
  }

  #properties(site: Site, piece: number): MembersDescription["properties"] {
    const object = this.#schemas.resolve(site.schema);
    if (object.type !== "object") {
      return [];
    }
    const {depth, inlined} = this.#part(site, site.schema);
    return objectProperties(object).map(({name, required, schema}) => ({
      name,
      ty: this.#id({schema, path: [...site.path, name], depth: depth + 1, inlined, optional: !required}, piece),
      optional: !required,
      ignored: false,
    }));
  }

  #shape(site: Site, piece: number): Shape {
    const {schema} = site;
    const schemas = this.#schemas;
    if (!site.bounded && (site.inlined || this.#pieces[piece]!.circular)) {
      const shortest = this.#shortest(site, piece);
      if (shortest !== undefined) {
        return site.inlined
          ? expression(shortest)
          : expression(`__genGenNested(() => ${this.#hole({...site, bounded: true, asked: true}, piece)}, () => ${shortest})`);
      }
    }

    // Objects and lists are never null, so that the helpers for them always exist.
    const nullable = this.#functionOf(schema) ? !!schema.nullable : schemas.isNullable(schema);
    if (nullable && !site.present && schema.type !== "null" && !schemas.isComposite(schema)) {
      const present = this.#id({...site, depth: site.depth + 1, present: true}, piece);
      return {kind: "union", members: [{kind: "null"}, {kind: "other", ty: present}]};
    }

    if (schema.type === "ref" && schemas.isEndless(schema)) {
      return expression("undefined as never");
    }
    const functionName = this.#functionOf(schema);
    if (functionName) {
      return expression(`${functionName}()`);
    }

    const resolved = schemas.resolve(schema);
    switch (resolved.type) {
      case "object":
        if (objectProperties(resolved).length === 0) {
          return expression("{}");
        }
        // The path to a function's own value has a stand-in name that must not get into the names below it.
        return site.path.length === 0 || site.depth > MAX_DEPTH
          ? expression(this.#hole({...site, bounded: true, asked: true}, piece))
          : {kind: "object"};
      case "union":
        return this.#union(site, resolved, piece);
      case "array":
        return this.#list(site, resolved, piece);
      case "tuple": {
        const items = [...(resolved.items ?? [])];
        while (resolved.rest && items.length < (resolved.min ?? 0)) {
          items.push(resolved.rest);
        }
        return expression(`[${items.map((item) => this.#hole(this.#part(site, item), piece)).join(", ")}]`);
      }
      case "any":
      case "unknown":
        return {kind: resolved.type};
      default:
        return expression(scalarExpression(resolved, this.#warn) ?? "undefined as never");
    }
  }

  #union(site: Site, union: ast.UnionSchemaNode, piece: number): Shape {
    const members = this.#schemas.members(union);
    if (members.length < 2) {
      const [schema] = members;
      return schema ? this.#shape({...site, schema, present: true}, piece) : expression("null");
    }
    const discriminator = union.discriminatorPropertyName ?? ast.schema.inferDiscriminator(members);
    if (site.root && discriminator && this.#schemas.isObject(union)) {
      const variants = members.map((member) => `() => ${this.#hole(this.#part(site, member), piece)}`);
      return expression(`__genGenVariant(overrides, ${JSON.stringify(discriminator)}, [${variants.join(", ")}])`);
    }
    return {
      kind: "union",
      members: members.map((member) => ({kind: "other", ty: this.#id(this.#part(site, member), piece)})),
    };
  }

  #list(site: Site, list: ast.ArraySchemaNode, piece: number): Shape {
    const item = this.#part(site, list.items?.[0] ?? ast.factory.createSchema({type: "unknown"}));
    const resolved = this.#schemas.resolve(item.schema);
    const composite = this.#schemas.isComposite(item.schema);
    const unique = !!list.unique && !composite;
    const distinct = resolved.type === "enum" ? literals(resolved).length : resolved.type === "boolean" ? 2 : Infinity;
    const most = Math.min(list.max ?? Infinity, unique ? distinct : Infinity);
    const min = Math.min(list.min ?? 1, most);
    // Faker can't compare objects, so as few as possible keeps them different.
    const max = list.unique && composite ? min : Math.min(most, min + 2);
    if (max === 0) {
      return expression("[]");
    }
    if (min === 1 && max === 3 && !unique) {
      return {kind: "array", item: this.#id(item, piece)};
    }
    const length = min === max ? `${min}` : `faker.number.int({ min: ${min}, max: ${max} })`;
    const value = `() => ${this.#hole(item, piece)}`;
    return expression(
      unique ? `faker.helpers.uniqueArray(${value}, ${length})` : `Array.from({ length: ${length} }, ${value})`,
    );
  }

  /**
   * How to end a value that would otherwise lead back to a schema that contains itself. Undefined if
   * the value needs no end, or has none and so is as short as it can be.
   */
  #shortest(site: Site, piece: number): string | undefined {
    const {schema, optional} = site;
    const schemas = this.#schemas;
    if (!schemas.leadsBack(schema)) {
      return undefined;
    }
    if (optional) {
      return "undefined";
    }
    if (!site.present && schemas.isNullable(schema)) {
      return "null";
    }
    const value = this.#functionOf(schema) ? undefined : schemas.resolve(schema);
    if (value?.type === "array" && !value.min) {
      return "[]";
    }
    if (value?.type !== "union") {
      return undefined;
    }
    const members = schemas.shortest(value);
    const others = schemas.members(value).filter((member) => !members.includes(member));
    return others.some((member) => schemas.recurses(member))
      ? this.#hole({...site, schema: ast.factory.createSchema({type: "union", members}), bounded: true, asked: true}, piece)
      : undefined;
  }
}

const expression = (value: string): Shape => ({kind: "literal", of: "string", value});

export function holesIn(text: string): string[] {
  return text.match(HOLE) ?? [];
}
