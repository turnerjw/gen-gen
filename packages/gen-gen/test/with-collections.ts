import ts from "typescript";

import {PATHS, functions, isCall, parts, splice, unwrap} from "./without-ends";

interface Output {
  content: string;
  warnings: string[];
}

/** What 0.2.0 wrote for the members of a `Map` and others, which TypeScript names by symbols. */
const INTERNAL = /^__@/;
const SKIPPED = /^Skipped imported type "(.*)": only object types/;
const UNUSED = "Unused faker overrides: ";

/**
 * Takes the functions out of 0.2.0's output that this version doesn't write, and warns about instead:
 * those for a `Map`, a `Set` or a date itself, or a union with one.
 */
export function withoutCollectionFunctions(published: Output, actual: Output): Output {
  const skipped = actual.warnings.filter((warning) => !published.warnings.includes(warning) && SKIPPED.test(warning));
  let {content} = published;
  for (const warning of skipped) {
    const name = SKIPPED.exec(warning)![1]!;
    const start = content.indexOf(`export type Generate${name}CallbackParam = `);
    if (start < 0) continue;
    const end = content.indexOf("\n}\n", start) + 3;
    content = `${content.slice(0, start).trimEnd()}\n${content.slice(end)}`.replace(PATHS, (line) =>
      line.startsWith(`  | "${name}.`) ? "" : line,
    );
  }
  return {content, warnings: published.warnings};
}

/**
 * Puts the tuples, Maps, Sets and other instances of `actual` into 0.2.0's output, but only where that has
 * - an object with a member that is named by a symbol,
 * - a list of a tuple's first element, or of words for an empty tuple,
 * - `{} as Map<...>` because it was too deep, or
 * - a call to a function that `withoutCollectionFunctions` took out.
 *
 * Override paths below those places go. So do suggestions for unused overrides, which named members of a
 * `Map`, if there is any such place.
 */
export function withCollections(published: Output, actual: Output): Output {
  const news = functions(actual.content);
  const names = new Set(news.map(({name}) => name));
  const places: string[] = [];

  const replace = (before: ts.Expression, after: ts.Expression, place: string): string => {
    const [old, now] = [unwrap(before), unwrap(after)];
    if (isCollection(old, now, names)) {
      places.push(place);
      return now.getText();
    }
    const [from, to] = [parts(old), parts(now)];
    if (from.kind !== to.kind) return old.getText();
    return splice(
      old,
      from.values.map(({name, value}, i) => {
        const text = replace(value, to.values[i]!.value, name === undefined ? place : `${place}.${name}`);
        return {node: value, text: ts.isParenthesizedExpression(value) && ts.isParenthesizedExpression(to.values[i]!.value) ? `(${text})` : text};
      }),
    );
  };

  const olds = functions(published.content);
  if (olds.length === 0 || olds.length !== news.length) return published;
  const file = olds[0]!.value.getSourceFile();
  const content = splice(file, olds.map(({value, type}, i) => ({node: value, text: replace(value, news[i]!.value, type.getText())})));
  if (places.length === 0) return published;

  const kept = new Set(actual.content.match(PATHS));
  const isBelow = (line: string) => places.some((place) => (JSON.parse(line.slice(4)) as string).startsWith(`${place}.`));
  return {
    content: content.replace(PATHS, (line) => (!kept.has(line) && isBelow(line) ? "" : line)),
    warnings: published.warnings,
  };
}

function isCollection(old: ts.Expression, now: ts.Expression, names: Set<string>): boolean {
  const isMapOrSet = ts.isNewExpression(now) && /^(Map|Set)$/.test(now.expression.getText());
  if (ts.isObjectLiteralExpression(old)) {
    const isInstance = ts.isAsExpression(now) && now.expression.getText() === "{}";
    return (isMapOrSet || isInstance) && old.properties.some(({name}) => name !== undefined && ts.isStringLiteral(name) && INTERNAL.test(name.text));
  }
  if (ts.isAsExpression(old)) {
    return isMapOrSet && /^\{\} as (Map|Set)</.test(old.getText());
  }
  if (isCall(old, "Array.from") && ts.isArrayLiteralExpression(now)) {
    const item = unwrap(parts(old).values[0]!.value).getText();
    return item === (now.elements[0]?.getText() ?? "faker.word.noun()");
  }
  return ts.isCallExpression(old) && /^generate/.test(old.expression.getText()) && !names.has(old.expression.getText());
}

/** Warnings about unused overrides depend on what else is in a `Map` or a tuple, so they are left out. */
export const withoutUnused = (warnings: string[]): string[] => warnings.filter((warning) => !warning.startsWith(UNUSED));
