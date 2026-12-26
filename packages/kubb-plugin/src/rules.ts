import type {FakerStrategyResult, Rule} from "@trnr/gen-gen/internal";

type FakerFunction = Exclude<FakerStrategyResult, string>;

/** A function is copied into the generated files. Anything else is the value itself. */
export type FakerOverride = FakerFunction | string | number | boolean | null;

/** How the tools that load `kubb.config.ts` rewrite the name `faker` when the config imports it. */
const IMPORTED_FAKER = /\b(?:_faker\d*|import_faker\d*|__vi_import_\d+__)\.faker\b/g;

export function overrideRule(key: string, override: FakerOverride): Rule {
  return typeof override === "function"
    ? functionRule(override, `The faker override for ${JSON.stringify(key)}`)
    : {expression: JSON.stringify(override), invokeMode: "raw"};
}

/** As in gen-gen, a string from a strategy is an expression, where a string override is a value. */
export function strategyRule(path: string, result: FakerStrategyResult): Rule {
  return typeof result === "function"
    ? functionRule(result, `The fakerStrategy result for ${path}`)
    : {expression: result, invokeMode: "raw"};
}

function functionRule(input: FakerFunction, label: string): Rule {
  const source = input.toString().replace(IMPORTED_FAKER, "faker");
  if (!isExpression(source)) {
    throw new Error(
      `${label} is a function whose source can't be copied into the generated file. ` +
        "Wrap it in an arrow function, such as (faker) => faker.internet.email().",
    );
  }
  if (input.length > 0) {
    return {expression: source, invokeMode: "callWithFaker"};
  }
  // `() => value` and `() => { return value; }` become the value, so it keeps its literal type.
  const body = /^\(\)\s*=>\s*(.+)$/s.exec(source)?.[1];
  const value = body?.startsWith("{") ? /^\{\s*return\b([^;]+);?\s*\}$/.exec(body)?.[1] : body;
  return value ? {expression: value.trim(), invokeMode: "raw"} : {expression: source, invokeMode: "call"};
}

function isExpression(source: string): boolean {
  try {
    new Function(`return (${source}\n)`);
    return true;
  } catch {
    return false;
  }
}
