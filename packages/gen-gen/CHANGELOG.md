# @trnr/gen-gen

## 0.3.0

### Minor Changes

- 9e19c49: Generate code with a core written in [Blood](https://github.com/anomalyco/blood) and shipped as WebAssembly.
  
  Fix a "Maximum call stack size exceeded" crash on types that contain themselves through arrays, such as `type Json = string | Json[]`.
- c590472: Type deep overrides the way they merge. With `deepMerge: true`, the default, nested objects can be partial at any depth:
  
  ```ts
  generateUser({ profile: { settings: { theme: "dark" } } });
  ```
  
  This worked before, but TypeScript reported the missing fields. Values that the merge can't complete still have to be whole: arrays, dates, functions, instances such as a `Map`, objects that can be `null` or `undefined`, and a union's variants. Types stay as they were with `deepMerge: false`.
  
  Regenerate your `data-gen.ts` to get the new types.
- fffc94b: Keep class instances in overrides. With `deepMerge: true`, the default, an instance that overrode a generated object was merged like a plain object: `new Money()` lost its methods, and a `Map`, a `URL` or `new Error("boom")` was ignored. Now only plain objects merge, and anything else arrives as the object you passed:
  
  ```ts
  const price = new Money(5, "NOK");
  generateOrder({ price }).price === price; // true
  ```
  
  - A nested instance has to have all of its fields. Before, the merge filled in the ones it lacked.
  - Where an expression in `FakerOverrides` makes an instance, such as `() => new Money()`, a partial object now replaces it, and there is no nested helper such as `generatePrice` for it. Both used to turn it into a plain object, and helpers did so with `deepMerge: false` too. The types no longer offer helpers for `Map` and `Set` properties.
  - An instance as the whole override, as in `generateUser(new User())`, still gives its fields to a new plain object.
  
  **Run gen-gen once after upgrading to 0.3.0.** The helper code in every generated file has changed, so `gen-gen --check` fails until you do.
- 8934d3e: Export the generator core at `@trnr/gen-gen/internal` for `@trnr/kubb-plugin-gen-gen`. It is not public API.
- 6ab52fa: Generate the same file on every machine. Types that `data-gen.ts` doesn't import, such as enums and branded types, are now written as `import("./types").Status`, or with their package's name. Before, the generated code named them by full path, such as `import("/Users/me/project/types").Status`, so `--check` failed on other machines and in CI.
  
  Run gen-gen once to replace the old paths. The new text is also what `FakerOverrides` keys and `typeText` in `FakerStrategy` see for these types.
- a30807e: Fix functions that never returned for types that contain themselves, such as `interface Node { children: Node[] }`. They now stop after one level of children: a list ends empty, a nullable or optional value ends as `null` or `undefined`, and a union ends in a member that doesn't lead back. Such types without a function of their own end the same way, where they used to become `{} as T`.
- 6926dc9: Generate tuples, Maps and Sets that compile and work:
  
  - `[number, string]` was read as an array of its first element. It now gets one value per element, in order. Optional elements always have a value, unless `optionalProperties` is `"omit"`. In casts, `FakerOverrides` keys and `typeText`, such a type is now `[string, number?]` instead of `[string, (number | undefined)?]`.
  - `Map`, `Set`, `ReadonlyMap` and `ReadonlySet` were written as object literals with their methods. They are now real ones with one to three entries, and what is inside follows `FakerOverrides` and `FakerStrategy` as in arrays.
  - TypeScript's internal names, such as `"__@iterator@42"`, no longer show up in generated code, `FakerOverridePaths` or warnings. Their numbers changed with the project, so `--check` could fail for no reason. Types with a member such as `[Symbol.iterator]`, and built-in ones that hold such a type, are now `{} as T`: `Promise`, `RegExp`, `Uint8Array` and `URL`, for example. Members named by your own symbols and `#private` ones are left out.
  
  An imported type that is a `Map`, a `Set` or a `Date` itself no longer gets a function, just like an array. gen-gen warns that it skipped it, which fails the run with `failOnWarn`. The function for a date also took the place of every other `Date` in the file.
  
  In files with one of these types, other unions can list their members in a new order once.
  
  Types that contain themselves through arrays and grow each time, such as `type Lists<T> = T | Lists<T[]>[]`, no longer crash gen-gen.

### Patch Changes

- 41f5067: Correct the README: `FakerStrategy` types, string overrides, and importing enums, branded types and generics.
- cafdf1a: Fix watch mode in the CLI and the Vite plugin:
  
  - Edits to type files regenerate the output. Before, both kept using the types they read first.
  - Files saved by replacing them, deleted and created again, or created after an import already named them are noticed. So are `.d.ts` files.
  - If the first run fails, `gen-gen --watch` and the Vite dev server report the error and wait for a fix. Builds still fail.
  - The Vite plugin no longer runs the generator twice at once.
  
  Fix arrays of types gen-gen can't fill in, such as `Record<string, number>[]`. They generated `() => {} as T`, which doesn't parse.

## 0.2.0

### Minor Changes

- 4ac8662: FakerStrategy now returns faker functions (e.g., `() => faker.string.uuid()`) instead of `{ expression, invokeMode }` objects, matching the FakerOverrides API.

### Patch Changes

- 2b2781d: Add comprehensive README to the published package

## 0.1.0

### Minor Changes

- 3b8c755: Initial release of @trnr/gen-gen
