import {Faker, en} from "@faker-js/faker";
import type {ast} from "kubb/kit";
import RandExp from "randexp";

import {literals, type SchemaNode} from "./schemas.js";

type StringNode = ast.StringSchemaNode;
type NumberNode = ast.NumberSchemaNode;

/** Strings for formats that Kubb has no schema type for. */
const FORMATS: Record<string, string> = {
  duration: "`P${faker.number.int({ min: 1, max: 30 })}D`",
  hostname: "faker.internet.domainName()",
  iban: "faker.finance.iban()",
  "idn-email": "faker.internet.email()",
  "idn-hostname": "faker.internet.domainName()",
  int32: "String(faker.number.int({ min: 1, max: 1000 }))",
  int64: "String(faker.number.int({ min: 1, max: 1000 }))",
  uint64: "String(faker.number.int({ min: 1, max: 1000 }))",
  iri: "faker.internet.url()",
  "iri-reference": "faker.internet.url()",
  "json-pointer": "`/${faker.word.noun()}`",
  jwt: "faker.internet.jwt()",
  password: "faker.internet.password()",
  phone: "faker.phone.number()",
  "relative-json-pointer": "`0/${faker.word.noun()}`",
  ulid: "faker.string.ulid()",
  "uri-reference": "faker.internet.url()",
  "uri-template": "faker.internet.url()",
};

const INTEGER_RANGES: Record<string, [number, number]> = {
  int8: [-(2 ** 7), 2 ** 7 - 1],
  uint8: [0, 2 ** 8 - 1],
  int16: [-(2 ** 15), 2 ** 15 - 1],
  uint16: [0, 2 ** 16 - 1],
  int32: [-(2 ** 31), 2 ** 31 - 1],
  uint32: [0, 2 ** 32 - 1],
};

export const pick = (values: string[]): string =>
  values.length === 1 ? values[0]! : `faker.helpers.arrayElement([${values.join(", ")}])`;

/** The Faker expression for a schema with no parts, or undefined for any other schema. */
export function scalarExpression(node: SchemaNode, warn: (message: string) => void): string | undefined {
  switch (node.type) {
    case "enum":
      return pick(literals(node));
    case "boolean":
      return "faker.datatype.boolean()";
    case "integer":
      return integerExpression(node);
    case "bigint":
      return `BigInt(${integerExpression(node)})`;
    case "number":
      return floatExpression(node);
    case "string":
      return stringExpression(node, warn);
    case "email":
      return affixed(node, "faker.internet.email()", "", "@example.com");
    case "url":
      return affixed(node, "faker.internet.url()", "https://example.com/", "");
    case "uuid":
      return "faker.string.uuid()";
    case "ipv4":
      return "faker.internet.ipv4()";
    case "ipv6":
      return "faker.internet.ipv6()";
    case "datetime":
      return node.local ? "faker.date.recent().toISOString().slice(0, 19)" : "faker.date.recent().toISOString()";
    case "date":
      return node.representation === "date" ? "faker.date.recent()" : "faker.date.recent().toISOString().slice(0, 10)";
    case "time":
      return node.representation === "date" ? "faker.date.recent()" : "faker.date.recent().toISOString().slice(11)";
    case "blob":
      return "new Blob([faker.word.noun()])";
    case "null":
      return "null";
    case "void":
      return "undefined";
    case "never":
      return "undefined as never";
    default:
      return undefined;
  }
}

/** Bounds for a random number: the schema's where it has them, and up to 1000 steps where it doesn't. */
function range(low: number | undefined, high: number | undefined, step: number): {min: number; max: number} {
  const span = 1000 * step;
  if (low !== undefined) {
    return {min: low, max: high ?? low + span};
  }
  if (high === undefined) {
    return {min: step, max: span};
  }
  return {min: high > step ? step : high > 0 ? 0 : high - span, max: high};
}

function integerExpression({min, max, exclusive, multipleOf = 1, format}: NumberNode): string {
  const [least, most] = INTEGER_RANGES[format ?? ""] ?? [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  const lows = [min === undefined ? undefined : Math.ceil(min), exclusive?.min === undefined ? undefined : Math.floor(exclusive.min) + 1];
  const highs = [max === undefined ? undefined : Math.floor(max), exclusive?.max === undefined ? undefined : Math.ceil(exclusive.max) - 1];
  // A step such as 0.5 or 1.5 allows only the integers that are also multiples of it.
  let step = multipleOf;
  for (let times = 2; !Number.isInteger(step) && times <= 1000; times++) {
    step = Number.isInteger(multipleOf * times) ? multipleOf * times : step;
  }
  const bounds = range(tightest(Math.max, lows), tightest(Math.min, highs), Number.isInteger(step) ? step : 1);
  return call("int", {
    min: Math.max(bounds.min, least),
    max: Math.min(bounds.max, most),
    ...(Number.isInteger(step) && step !== 1 && {multipleOf: step}),
  });
}

function floatExpression({min, max, exclusive, multipleOf}: NumberNode): string {
  const low = tightest(Math.max, [min, exclusive?.min]);
  const high = tightest(Math.min, [max, exclusive?.max]);
  const bounds = range(low, high, multipleOf ?? 1);
  const width = bounds.max - bounds.min;
  const inset = multipleOf ?? (width >= 1 ? 0.01 : width / 1000);
  if (exclusive?.min !== undefined && exclusive.min === low) {
    bounds.min += inset;
  }
  if (exclusive?.max !== undefined && exclusive.max === high) {
    bounds.max -= inset;
  }
  return call("float", {...bounds, ...(multipleOf ? {multipleOf} : width >= 1 && {fractionDigits: 2})});
}

function tightest(choose: (...values: number[]) => number, bounds: (number | undefined)[]): number | undefined {
  const known = bounds.filter((bound) => bound !== undefined);
  return known.length > 0 ? choose(...known) : undefined;
}

function call(method: "int" | "float", options: Record<string, number>): string {
  const entries = Object.entries(options).map(([name, value]) => `${name}: ${value}`);
  return `faker.number.${method}({ ${entries.join(", ")} })`;
}

function letters(min: number, max: number): string {
  return `faker.string.alpha({ length: ${min === max ? min : `{ min: ${min}, max: ${max} }`} })`;
}

/** Faker's own value, or one of the right length when the schema's limits could rule Faker's out. */
function affixed({min = 0, max = Infinity}: {min?: number; max?: number}, usual: string, before: string, after: string): string {
  if (min <= 10 && max >= 80) {
    return usual;
  }
  const fixed = before.length + after.length;
  const least = Math.max(1, min - fixed);
  return `\`${before}\${${letters(least, Math.max(least, Math.min(max - fixed, least + 20)))}}${after}\``;
}

function stringExpression(node: StringNode, warn: (message: string) => void): string {
  const {min = 0, max = Infinity, pattern, format} = node;
  const examples = (node.examples ?? []).filter((example) => typeof example === "string");
  if (pattern !== undefined) {
    const expression = patternExpression(pattern, min, max, examples);
    if (expression) {
      return expression;
    }
    warn(`No value found for the pattern ${JSON.stringify(pattern)}. Add an example to the schema or a faker override.`);
  }
  if (format && FORMATS[format]) {
    return FORMATS[format];
  }
  const encoding = node.content?.encoding?.toLowerCase();
  if (encoding === "base64" || encoding === "base64url") {
    return encoding === "base64" ? "btoa(faker.word.noun())" : "faker.string.alphanumeric(8)";
  }
  // Faker can't know what an unlisted format looks like, but the spec's examples show it.
  if (format && examples.length > 0) {
    return pick(examples.map((example) => JSON.stringify(example)));
  }
  if (min <= 1 && max >= 40) {
    return "faker.word.noun()";
  }
  const least = Math.max(min, Math.min(1, max));
  return max === 0 ? '""' : letters(least, Math.min(max, least + 20));
}

/** Seeded, so the same spec always generates the same files. */
const SEED = 1;
const SAMPLES = 200;

/**
 * Faker supports only part of the regular expression syntax and returns wrong strings for the rest.
 * So its output is tried first, then a fixed set of strings that match, then the spec's examples.
 */
function patternExpression(pattern: string, min: number, max: number, examples: string[]): string | undefined {
  const matcher = compile(pattern, "u") ?? compile(pattern);
  const matches = (value: string): boolean =>
    !!matcher?.test(value) && [...value].length >= min && [...value].length <= max;

  for (const source of [pattern, withoutClassEscapes(pattern)]) {
    const candidate = compile(source);
    const faker = new Faker({locale: en, seed: SEED});
    const samples = candidate ? attempts(() => faker.helpers.fromRegExp(candidate)) : [];
    if (samples.length > 0 && samples.every(matches)) {
      return `faker.helpers.fromRegExp(${candidate})`;
    }
  }

  const strings = new Set(randomStrings(pattern).filter(matches));
  const found = strings.size > 0 ? [...strings].slice(0, 10) : examples.filter(matches);
  return found.length > 0 ? pick(found.map((value) => JSON.stringify(value))) : undefined;
}

function compile(pattern: string, flags?: string): RegExp | undefined {
  try {
    return new RegExp(pattern, flags);
  } catch {
    return undefined;
  }
}

/** `\d`, `\w` and `\s` as the character classes they stand for, which Faker does understand. */
function withoutClassEscapes(pattern: string): string {
  const classes: Record<string, string> = {d: "0-9", w: "A-Za-z0-9_", s: " "};
  let inClass = false;
  return pattern.replace(/\\(.)|[[\]]/gs, (match, escaped?: string) => {
    if (escaped === undefined) {
      inClass = match === "[";
      return match;
    }
    const members = classes[escaped] ?? (/[a-z\d\\\]^]/i.test(escaped) ? undefined : escaped);
    return members === undefined ? match : inClass ? members : `[${members}]`;
  });
}

function randomStrings(pattern: string): string[] {
  const faker = new Faker({locale: en, seed: SEED});
  let generator: RandExp | undefined;
  return attempts(() => {
    if (!generator) {
      generator = new RandExp(pattern);
      generator.max = 10;
      generator.randInt = (min, max) => faker.number.int({min, max});
    }
    return generator.gen();
  });
}

/** Strings from a generator that may throw on syntax it doesn't know. */
function attempts(generate: () => string): string[] {
  try {
    return Array.from({length: SAMPLES}, generate);
  } catch {
    return [];
  }
}
