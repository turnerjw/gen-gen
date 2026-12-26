---
"@trnr/gen-gen": minor
---

Generate tuples, Maps and Sets that compile and work:

- `[number, string]` was read as an array of its first element. It now gets one value per element, in order. Optional elements always have a value, unless `optionalProperties` is `"omit"`. In casts, `FakerOverrides` keys and `typeText`, such a type is now `[string, number?]` instead of `[string, (number | undefined)?]`.
- `Map`, `Set`, `ReadonlyMap` and `ReadonlySet` were written as object literals with their methods. They are now real ones with one to three entries, and what is inside follows `FakerOverrides` and `FakerStrategy` as in arrays.
- TypeScript's internal names, such as `"__@iterator@42"`, no longer show up in generated code, `FakerOverridePaths` or warnings. Their numbers changed with the project, so `--check` could fail for no reason. Types with a member such as `[Symbol.iterator]`, and built-in ones that hold such a type, are now `{} as T`: `Promise`, `RegExp`, `Uint8Array` and `URL`, for example. Members named by your own symbols and `#private` ones are left out.

An imported type that is a `Map`, a `Set` or a `Date` itself no longer gets a function, just like an array. gen-gen warns that it skipped it, which fails the run with `failOnWarn`. The function for a date also took the place of every other `Date` in the file.

In files with one of these types, other unions can list their members in a new order once.

Types that contain themselves through arrays and grow each time, such as `type Lists<T> = T | Lists<T[]>[]`, no longer crash gen-gen.
