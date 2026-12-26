import ts from "typescript";

import {PATHS, START, functions, isCall, parts, splice, unwrap, withParentheses} from "./without-ends";

interface Output {
  content: string;
  warnings: string[];
}

const SKIPPED = /^Skipped imported type "(.*)": only object types/;

/**
 * Takes the functions out of 0.2.0's output that this version doesn't write, and warns about instead:
 * those for a `Map`, a `Set` or a date itself, or a union with a `Map` or a `Set`. Returns `published`
 * itself if there are none.
 */
export function withoutCollectionFunctions(published: Output, actual: Output, types: string): Output {
  const statements = types.split(/\n(?=export )/);
  const typeOf = (name: string): string => {
    const start = `export type ${name} = `;
    const type = statements.find((statement) => statement.startsWith(start))?.slice(start.length) ?? "";
    const other = /^\(*([^\s();]+)\)*;/.exec(type)?.[1];
    return (other && typeOf(other)) || type;
  };
  const added = actual.warnings.filter(
    (warning) => !published.warnings.includes(warning) && /\b(Map|Set)<|^\(*Date\)*;/.test(typeOf(SKIPPED.exec(warning)?.[1] ?? "")),
  );
  if (added.length === 0) return published;
  let {content} = published;
  for (const warning of added) {
    const name = SKIPPED.exec(warning)![1]!;
    const at = content.indexOf(`\nexport function generate${name}(`);
    if (at < 0) continue;
    const start = content.lastIndexOf("\n\nexport type ", at);
    content = content.slice(0, start) + content.slice(content.indexOf("\n}\n", at) + 2);
    content = content.replace(PATHS, (line) => (line.startsWith(`  | "${name}.`) ? "" : line));
  }
  const kept = actual.warnings.filter((warning) => added.includes(warning) || published.warnings.includes(warning));
  return {content: withPaths(content), warnings: [...kept, ...published.warnings.filter((warning) => !kept.includes(warning))]};
}

/**
 * Puts the tuples, Maps, Sets and other instances of `actual` into 0.2.0's output, but only where that has
 * - an object with a member that is named by a symbol,
 * - a list of a tuple's first element, or of words for an empty tuple,
 * - `{} as Map<...>` because it was too deep, or
 * - a call to a function that `withoutCollectionFunctions` took out.
 *
 * Override paths below those places go. In a file with such a place, or `without` a function, a union's
 * members can also have another order: 0.2.0 read the methods of a `Map`, and TypeScript lists members by
 * when it first met them. If there is nothing to change, this returns `published` itself.
 *
 * `withoutEnds` may have put some of 0.2.0's code into `actual`. There only the paths go.
 */
export function withCollections(published: Output, actual: Output, without: boolean): Output {
  const start = published.content.indexOf(START);
  if (start < 0) return published;
  const olds = functions(withParentheses(published.content.slice(start)));
  const news = functions(actual.content.slice(actual.content.indexOf(START)));
  if (olds.length === 0 || olds.length !== news.length) return published;
  const names = new Set(news.map(({name}) => name));
  const places: string[] = [];

  const replace = (before: ts.Expression, after: ts.Expression, place: string): string => {
    const [old, now] = [unwrap(before), unwrap(after)];
    if (isCollection(old, now, names)) {
      places.push(place);
      return now.getText();
    }
    if (ts.isAsExpression(old) && ts.isAsExpression(now) && old.expression.getText() === now.expression.getText()) {
      return sorted(old.type) === sorted(now.type) ? now.getText() : old.getText();
    }
    const [from, to] = [parts(old), parts(now)];
    if (from.kind !== to.kind) return old.getText();
    const values = from.values.map(({name, value}, i) => {
      const next = to.values[i]!.value;
      const text = replace(value, next, name === undefined ? place : `${place}.${name}`);
      return {node: value, text: ts.isParenthesizedExpression(value) && ts.isParenthesizedExpression(next) ? `(${text})` : text};
    });
    if (from.kind.startsWith("pick") && values.some(({text}, i) => text !== to.values[i]!.value.getText())) {
      const left = from.values.map(({value}) => value);
      for (const {value} of to.values) {
        const match = left.findIndex((other) => replace(other, value, place) === value.getText());
        if (match >= 0) left.splice(match, 1);
      }
      if (left.length === 0) return now.getText();
    }
    return splice(old, values);
  };

  const file = olds[0]!.value.getSourceFile();
  const content = splice(file, olds.map(({value, type}, i) => ({node: value, text: replace(value, news[i]!.value, type.getText())})));
  if (places.length === 0 && !without) return published;

  const kept = new Set(actual.content.match(PATHS));
  const isBelow = (line: string) => places.some((place) => (JSON.parse(line.slice(4)) as string).startsWith(`${place}.`));
  return {
    content: published.content.slice(0, start) + withPaths(content.replace(PATHS, (line) => (!kept.has(line) && isBelow(line) ? "" : line))),
    warnings: published.warnings,
  };
}

function isCollection(old: ts.Expression, now: ts.Expression, names: Set<string>): boolean {
  const isMapOrSet = ts.isNewExpression(now) && /^(Map|Set)$/.test(now.expression.getText());
  if (ts.isObjectLiteralExpression(old)) {
    const isInstance = ts.isAsExpression(now) && now.expression.getText() === "{}";
    return (isMapOrSet || isInstance || now.getText() === old.getText()) && old.properties.some(({name}) => name && ts.isStringLiteral(name) && name.text.startsWith("__@"));
  }
  if (ts.isAsExpression(old)) {
    return isMapOrSet && /^\{\} as (Map|Set)</.test(old.getText());
  }
  const elements = ts.isArrayLiteralExpression(now) ? now.elements : isCall(now, "__genGenTuple") ? now.arguments : undefined;
  if (isCall(old, "Array.from") && elements) {
    const item = unwrap(parts(old).values[0]!.value).getText();
    return item === (elements[0]?.getText() ?? "faker.word.noun()");
  }
  return ts.isCallExpression(old) && /^generate/.test(old.expression.getText()) && !names.has(old.expression.getText());
}

/** A type's text, with the members of its unions in alphabetical order. */
const sorted = (type: ts.TypeNode): string =>
  ts.isUnionTypeNode(type) ? type.types.map((member) => member.getText()).sort().join(" | ") : type.getText();

const withPaths = (content: string): string => content.replace(`${START} =\n;`, `${START} = never;`);

/** The code without the function that some tuples are written with. */
export const withoutTupleHelper = (code: string): string =>
  code.replace(/^\/\*\* Returns its arguments as a tuple.*\nfunction __genGenTuple[^]*?\n}\n\n/m, "");

/** Which overrides and filters match depends on the members of a `Map` and on the functions left. */
export const withoutUnmatched = (warnings: string[]): string[] =>
  warnings.filter((warning) => !/^(Unused faker overrides|Unmatched (include|exclude) filters): /.test(warning));
