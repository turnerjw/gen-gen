/**
 * Puts the new rule for which overrides merge into the output of 0.2.0, which merged instances like
 * plain objects and gave them nested helpers. Changes the three places that decide it, and nothing else.
 */
export function withWholeInstances(published: string, actual: string): string {
  return published
    .replace("      : T extends Date\n", "      : T extends Date | ReadonlyMap<any, any> | ReadonlySet<any>\n")
    .replace(rule(published), () => rule(actual))
    .replace(
      "if (!__genGenIsMergeable(base) || !__genGenIsMergeable(overrides)) {",
      'if (!__genGenIsMergeable(base) || typeof overrides !== "object" || Array.isArray(overrides) || overrides instanceof Date) {',
    );
}

const rule = (code: string): string =>
  code.slice(code.indexOf("function __genGenIsMergeable("), code.indexOf("function __genGenMergeDeep<"));
