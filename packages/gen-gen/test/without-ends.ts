import ts from "typescript";

interface Output {
  content: string;
  warnings: string[];
}

/**
 * Takes out of `actual` how types that contain themselves end, which 0.2.0 got wrong: their
 * functions never returned, and such types without a function became `{} as T`.
 *
 * - `__genGenNested(() => value, () => end)` becomes `value`, and the helper goes.
 * - Where a value differs from one in `published` that has a `{} as T` or a function for a type in a
 *   cycle, the published one comes back. Override paths and warnings below that place go.
 *
 * Everything else stays, so that comparing the result with `published` finds any other difference.
 */
export function withoutEnds(published: Output, actual: Output, types: string): Output {
  const start = actual.content.indexOf(START);
  if (start < 0 || !published.content.includes(START)) return actual;
  const code = actual.content.slice(start);
  const olds = functions(withParentheses(published.content.slice(published.content.indexOf(START))));
  const news = functions(code);
  const inCycle = cycles(types);
  const typeOf = new Map(news.map(({name, type}) => [name, type]));
  const places: string[] = [];

  const revert = (a: ts.Expression, b: ts.Expression, place: string): string => {
    const old = unwrap(a);
    const now = unwrap(nestedValue(b) ?? b);
    const [from, to] = [parts(old), parts(now)];
    if (old.getText() === now.getText()) return now.getText();
    if (from.kind === to.kind) {
      return splice(
        now,
        to.values.map(({name, value}, i) => {
          const before = from.values[i]!.value;
          const text = revert(before, value, name === undefined ? place : `${place}.${name}`);
          return {node: value, text: ts.isParenthesizedExpression(before) ? `(${text})` : text};
        }),
      );
    }
    if (!typesIn(old, typeOf).some(inCycle)) return now.getText();
    places.push(place);
    return old.getText();
  };

  const edits = news.map(({value, type}, i) => ({node: value, text: olds[i] ? revert(olds[i].value, value, type.getText()) : value.getText()}));
  const reverted = news[0] ? splice(news[0].value.getSourceFile(), edits) : code;

  const isBelow = (path: string) => places.some((place) => path === place || path.startsWith(`${place}.`));
  const paths = new Set(published.content.match(PATHS));
  return {
    content:
      actual.content.slice(0, start) +
      reverted
        .replace(/^var __genGenIsNested = false;\n[^]*?\n}\n\n(?=export type )/m, "")
        .replace(PATHS, (line) => (!paths.has(line) && isBelow(JSON.parse(line.slice(4)) as string) ? "" : line)),
    warnings: actual.warnings.filter(
      (warning) => published.warnings.includes(warning) || !isBelow(/^Index signature .* not materialized at ([^]*)\.$/.exec(warning)?.[1] ?? ""),
    ),
  };
}

export const START = "export type FakerOverridePaths";
export const PATHS = /^ {2}\| ".*"\n/gm;

const parse = (code: string): ts.SourceFile => ts.createSourceFile("code.ts", code, ts.ScriptTarget.ESNext, true);

/** The value each generated function starts from. */
export function functions(code: string): {name: string; type: ts.TypeNode; value: ts.Expression}[] {
  return parse(code).statements.flatMap((statement) => {
    if (!ts.isFunctionDeclaration(statement)) return [];
    const [first] = statement.body!.statements;
    const base = first && ts.isVariableStatement(first) ? first.declarationList.declarations[0]! : undefined;
    return base?.name.getText() === "base" ? [{name: statement.name!.text, type: base.type!, value: base.initializer!}] : [];
  });
}

/** 0.2.0's `() => {} as T` doesn't parse. The type ends where a bracket closes that it didn't open. */
export function withParentheses(code: string): string {
  const [head, ...rest] = code.split("() => {} as ");
  return rest.reduce((done, text) => {
    let open = 0;
    const end = text.search(/[()[\]{}]/) < 0 ? text.length : [...text.matchAll(/"(?:[^"\\]|\\.)*"|`[^`]*`|[()[\]{}]/g)].find(([token]) => {
      if (token.length === 1) open += "([{".includes(token) ? 1 : -1;
      return open < 0;
    })!.index;
    return `${done}() => ({} as ${text.slice(0, end)})${text.slice(end)}`;
  }, head!);
}

export const unwrap = (node: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(node) ? node.expression : node);

export const isCall = (node: ts.Node, name: string): node is ts.CallExpression =>
  ts.isCallExpression(node) && node.expression.getText() === name;

function nestedValue(node: ts.Expression): ts.Expression | undefined {
  return isCall(node, "__genGenNested") ? ((node.arguments[0] as ts.ArrowFunction).body as ts.Expression) : undefined;
}

/** The values inside a value, and a kind that is the same for two values that differ only in them. */
export function parts(node: ts.Expression): {kind: string; values: {name?: string; value: ts.Expression}[]} {
  if (ts.isObjectLiteralExpression(node) && node.properties.every(ts.isPropertyAssignment)) {
    const values = node.properties.map(({name, initializer}) => ({name: (name as ts.Identifier | ts.StringLiteral).text, value: initializer}));
    return {kind: JSON.stringify(values.map(({name}) => name)), values};
  }
  if (isCall(node, "Array.from") && node.arguments[1] && ts.isArrowFunction(node.arguments[1])) {
    return {kind: "list", values: [{value: node.arguments[1].body as ts.Expression}]};
  }
  if (ts.isConditionalExpression(node)) {
    return {kind: `? ${node.whenFalse.getText()}`, values: [{value: node.whenTrue}]};
  }
  if (isCall(node, "faker.helpers.arrayElement") && node.arguments[0] && ts.isArrayLiteralExpression(node.arguments[0])) {
    const values = node.arguments[0].elements.map((value) => ({value}));
    return {kind: `pick ${values.length}`, values};
  }
  return {kind: node.getText(), values: []};
}

/** The text of a node, with other text for some of the nodes in it. */
export function splice(node: ts.Node, edits: {node: ts.Node; text: string}[]): string {
  let text = node.getSourceFile().text;
  let end = node.getEnd();
  for (const edit of edits.toReversed()) {
    end += edit.text.length - (edit.node.getEnd() - edit.node.getStart());
    text = text.slice(0, edit.node.getStart()) + edit.text + text.slice(edit.node.getEnd());
  }
  return text.slice(ts.isSourceFile(node) ? 0 : node.getStart(), end);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** The types that a value has a `{} as T` for, or calls the function of. */
function typesIn(value: ts.Node, typeOf: Map<string, ts.TypeNode>): ts.TypeNode[] {
  const found: ts.TypeNode[] = [];
  walk(value, (node) => {
    if (ts.isAsExpression(node) && node.expression.getText() === "{}") found.push(node.type);
    const type = ts.isCallExpression(node) && typeOf.get(node.expression.getText());
    if (type) found.push(type);
  });
  return found;
}

/** Whether a type names one that leads back to itself. */
function cycles(types: string): (type: ts.TypeNode) => boolean {
  const names = (node: ts.Node): string[] => {
    const found: string[] = [];
    walk(node, (child) => ts.isIdentifier(child) && found.push(child.text));
    return found;
  };
  const mentions = new Map(
    parse(types).statements.flatMap((statement): [string, string[]][] => {
      if (ts.isInterfaceDeclaration(statement)) return [[statement.name.text, statement.members.flatMap(names)]];
      return ts.isTypeAliasDeclaration(statement) ? [[statement.name.text, names(statement.type)]] : [];
    }),
  );
  const leadsTo = (from: string, to: string, seen = new Set<string>()): boolean =>
    (mentions.get(from) ?? []).some((name) => name === to || (!seen.has(name) && leadsTo(name, to, seen.add(name))));
  return (type) => names(type).some((name) => leadsTo(name, name));
}
