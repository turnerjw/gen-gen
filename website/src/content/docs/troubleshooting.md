---
title: Troubleshooting
summary: Common warnings, errors, and their fixes.
keywords: [errors, warnings, diagnostics, fixes]
---

## CLI errors

### `Unknown argument: <flag>`

You passed a flag that doesn't exist. gen-gen only accepts 7 flags: `--input`, `--cwd`, `--check`, `--dry-run`, `--fail-on-warn`, `--watch`, and `--help`. All other configuration lives inside your data-gen file. See [Configuration](/docs/configuration).

### `--watch cannot be combined with --check or --dry-run`

Watch mode continuously writes changes. It can't also check without writing or print to stdout. Run these modes separately.

### `ENOENT: no such file or directory, open '<path>'`

The input file doesn't exist at the resolved path. Check your `--input` and `--cwd` flags.

## Generation warnings

### `Skipped imported type "X": generic type requires ConcreteGenerics entry`

You imported a generic type like `ApiEnvelope<T>` as a type-only import. gen-gen can't generate a function for an open generic. Add a concrete instantiation:

```ts
type ConcreteGenerics = [ApiEnvelope<User>];
```

The warning stays while the generic type itself is in an `import type`. Import it without `type`: `import { ApiEnvelope } from "./types"`.

### `Skipped imported type "X": only object types are supported for generators`

gen-gen can only generate functions for object-like types. Arrays, tuples, dates, Maps, Sets, primitives, enums, and unions of those can't have a generator of their own. To generate an array or a `Map`, wrap it in an object type. If the type is only there so that generated code can name it, such as an enum, import it without `type`.

### `Skipped imported type "X": marked with @gen-gen-ignore`

The type has a `/** @gen-gen-ignore */` JSDoc tag. Remove the tag if you want a generator for it.

### `Skipped ConcreteGenerics entry "X": ...`

A type in your `ConcreteGenerics` tuple was skipped. The end of the message says why: it's marked with `@gen-gen-ignore`, or it isn't an object type.

### `Unmatched include filters: X, Y` / `Unmatched exclude filters: X, Y`

Your `IncludeGenerators` or `ExcludeGenerators` tuple contains types that don't match any imported type. This usually means the type was renamed or removed. Update your filter to match current types.

### `Unused faker overrides: X`

A key in your `FakerOverrides` object didn't match any property during generation. The warning often includes a "Did you mean?" suggestion. Common causes:

- Typo in the key
- The type or property was renamed
- The type was excluded by filters

### `Ignored FakerOverrides: expected an object literal`

The `FakerOverrides` variable must be assigned an inline object literal, optionally with `as const`. It can't be a reference to another variable, a function call, or an object with `satisfies`.

```ts
// This works
const FakerOverrides = { email: () => faker.internet.email() } as const;

// This doesn't
const overrides = { email: () => faker.internet.email() };
const FakerOverrides = overrides; // won't be parsed
```

### `Ignored FakerOverrides property: only identifier and string-literal keys are supported`

Override keys must be identifiers (`email`) or string literals (`"User.email"`). Computed keys (`[someVar]`) aren't supported.

### `Index signature (X) not materialized at Y`

Index signatures (`[key: string]: T`) can't be generated because gen-gen doesn't know what keys to create. The property is emitted as `{} as T`. Set `indexSignatures: "ignore"` in your `GenGenConfig` to suppress this warning, or keep `"warn"` to track them.

## Unexpected output

### Generated code contains `import("...").Type`

A property has a type that `data-gen.ts` doesn't import, such as an enum or a branded string. gen-gen names it by its path from `data-gen.ts`, as in `import("./types").Status`, or by its package. That works as it is. If you prefer the short name, import the type without `type` and run gen-gen again:

```ts
import { Status } from "./types";
import type { Ticket } from "./types";
```

If your `tsconfig.json` sets `verbatimModuleSyntax`, TypeScript wants `import type` for branded types. That works too, but gen-gen warns that it skipped them.

gen-gen 0.2.0 and older wrote the file's full path, such as `import("/Users/me/project/types").Status`, so `--check` failed on every other machine. Run gen-gen again to replace those paths.

### `Cannot find name 'X'` in generated code

A property has a type that its file doesn't export, so nothing outside that file can name it. Export the type and run gen-gen again.

### `Maximum call stack size exceeded` from a generated function

gen-gen 0.2.0 and older wrote functions that never returned for [types that contain themselves](/docs/using-generators#types-that-contain-themselves). Update gen-gen and run it again. If it still happens, look for an override that calls the generator it belongs to.

### `FakerStrategy` has no effect

gen-gen skips a strategy that it can't run, without a warning. Usually there's a type inside the function. See [Faker strategies](/docs/configuration#faker-strategies).

## Debug workflow

1. **Preview output**: run with `--dry-run` to inspect what gen-gen would write without changing files.

2. **Catch regressions in CI**: add `--check --fail-on-warn` to your CI pipeline to fail on stale generators or warning regressions.

3. **Watch diagnostics**: set `GEN_GEN_WATCH_DIAGNOSTICS=1` to see which file triggered regeneration and how long it took.
