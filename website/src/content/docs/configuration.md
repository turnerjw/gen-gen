---
title: Configuration
summary: All in-file configuration options for gen-gen including faker overrides, faker strategies, GenGenConfig, and type filters.
keywords: [config, faker overrides, faker strategy, deepMerge, optionalProperties, indexSignatures, include, exclude]
---

gen-gen is configured entirely inside your `data-gen.ts` file. There are no separate config files. Every option below is a specially-named variable or type alias that gen-gen reads at generation time.

## Faker overrides

Override the default Faker expression for specific properties by declaring a `FakerOverrides` variable. Keys are dot-separated paths that match properties during generation.

gen-gen writes a `TypedFakerOverrides` type into your file, which completes the keys that exist. It's there after the first run. Give it to your `FakerOverrides` variable:

```ts
const FakerOverrides: TypedFakerOverrides = {
  "User.id": () => faker.string.uuid(),
  "User.createdAt": () => faker.date.recent().toISOString(),
  email: () => faker.internet.email(),
};
```

A type annotation and `as const` both work. gen-gen doesn't read an object with `satisfies`.

### Key matching

Keys are matched in priority order (first match wins):

1. `TypeName.property.nested.path`: full path from root type
2. `property.nested.path`: path without the type prefix
3. `propertyName`: just the leaf property name
4. Declared type text (the literal type annotation on the property)
5. Type alias name (if the type is a named alias)
6. Resolved type text, which is `import("./types").Status` for a type `data-gen.ts` doesn't import

All matching is **case-insensitive** and whitespace is stripped.

### Value formats

Override values can be:

- **Arrow functions with no parameters**: the body is inlined directly:
  ```ts
  "User.id": () => faker.string.uuid()
  // Generated: id: faker.string.uuid()
  ```

- **Arrow functions with a `faker` parameter**: called with the faker instance:
  ```ts
  "User.id": (faker) => faker.string.uuid()
  // Generated: id: ((faker) => faker.string.uuid())(faker)
  ```

- **Property access expressions**: called automatically:
  ```ts
  "User.id": faker.string.uuid
  // Generated: id: faker.string.uuid()
  ```

- **Anything else**: inserted as you wrote it, quotes included:
  ```ts
  "User.role": "admin"
  // Generated: role: "admin"
  ```

### Unused override warnings

If an override key doesn't match any property during generation, gen-gen emits a warning with a "Did you mean?" suggestion based on the nearest match. Use `--fail-on-warn` in CI to catch stale overrides.

## Faker strategies

For project-wide conventions that go beyond individual property overrides, define a `FakerStrategy` function. It runs as a fallback for every property that doesn't have a direct `FakerOverrides` match.

```ts
type Strategy = (
  context: import("@trnr/gen-gen").FakerStrategyContext,
) => import("@trnr/gen-gen").FakerStrategyResult | undefined;

const FakerStrategy: Strategy = (context) => {
  // Use semantic faker methods for known patterns
  if (context.propertyName === "email") {
    return () => faker.internet.email();
  }
  if (context.propertyName === "id" && context.typeText === "string") {
    return () => faker.string.uuid();
  }
  // Return undefined to use the default behavior
  return undefined;
};
```

gen-gen runs this function on its own while it generates, which has two consequences:

- **The function must be plain JavaScript.** Put its types on the variable, as above. If there's a type inside the function, such as `(context: FakerStrategyContext) =>`, gen-gen skips the whole strategy without a warning.
- **It can't use anything outside itself**, such as a helper function or an imported value. Generation then fails with an error like `isEmail is not defined`. The functions it returns can, because gen-gen only copies their code.

### FakerStrategyContext

The callback receives a context object with these fields:

| Field | Type | Description |
|---|---|---|
| `rootTypeText` | `string` | The name of the root type being generated (e.g., `"User"`) |
| `propertyPath` | `string[]` | Full path from root (e.g., `["profile", "settings", "theme"]`) |
| `propertyName` | `string \| undefined` | The leaf property name (e.g., `"theme"`) |
| `path` | `string` | Dot-joined path (e.g., `"profile.settings.theme"`) |
| `typeText` | `string` | Resolved TypeScript type text (e.g., `"string"`). A type that `data-gen.ts` doesn't import reads `import("./types").Status` |
| `aliasTypeText` | `string \| undefined` | The type alias name if one exists (e.g., `"UserId"`) |
| `declaredTypeText` | `string \| undefined` | The literal type annotation text from source |

### FakerStrategyResult

Return one of:

- `undefined`: skip, use default behavior
- A string, inserted as code: `"faker.internet.email()"` generates `faker.internet.email()`
- A function, which works as it does in `FakerOverrides`: `() => faker.string.uuid()`

### Priority order

`FakerOverrides` always takes priority over `FakerStrategy`. The full resolution order is:

1. Direct `FakerOverrides` match
2. `FakerStrategy` return value
3. Built-in type defaults (e.g., `faker.word.noun()` for strings)

## GenGenConfig

Control generator behavior with a `GenGenConfig` variable:

```ts
const GenGenConfig = {
  deepMerge: true,
  optionalProperties: "include",
  indexSignatures: "ignore",
} as const;
```

To have TypeScript check the options, annotate the variable with `import("@trnr/gen-gen").GenGenConfigOptions`. Don't use `import type` for that: gen-gen writes a generator for every object type you import that way.

### Options

| Option | Values | Default | Description |
|---|---|---|---|
| `deepMerge` | `true` / `false` | `true` | When `true`, overrides are deep-merged into the base object. When `false`, overrides use shallow spread (`{ ...base, ...overrides }`). |
| `optionalProperties` | `"include"` / `"omit"` | `"include"` | When `"include"`, optional properties are generated with a random choice between the value and `undefined`. When `"omit"`, optional properties are skipped entirely, and so are a tuple's optional elements, which otherwise always have a value. |
| `indexSignatures` | `"ignore"` / `"warn"` | `"ignore"` | Index signatures (`[key: string]: T`) can't be materialized. `"ignore"` silently skips them. `"warn"` emits a warning for each one. |

### Deep merge behavior

With `deepMerge: true` (the default), an override for a nested field keeps the rest of its parent:

```ts
const user = generateUser({ profile: { settings: { theme: "dark" } } });
// profile.name and profile.settings.locale are preserved
```

The types of overrides follow this setting: nested objects can be partial wherever the merge can fill in the rest. [Deep merge](/docs/using-generators#deep-merge-default) lists the values that have to be whole.

With `deepMerge: false`, overrides use a shallow spread, and TypeScript reports the missing `name` and `locale`:

```ts
const user = generateUser({ profile: { settings: { theme: "dark" } } });
// profile completely replaces the generated profile
// profile.name is gone, profile.settings.locale is gone
```

## IncludeGenerators / ExcludeGenerators

Filter which types get generators using tuple type aliases:

```ts
// Only generate for Account and Session (ignore other imported types)
type IncludeGenerators = [Account, Session];

// Exclude specific types
type ExcludeGenerators = [InternalType];
```

When `IncludeGenerators` is present, only listed types get generators. `ExcludeGenerators` removes types even if they appear in `IncludeGenerators`. Both support concrete generic types like `Envelope<Session>`.

Without `IncludeGenerators`, or with an empty one, every imported type gets a generator. Unmatched filter entries produce warnings. Use `--fail-on-warn` to catch stale filters in CI.

## ConcreteGenerics

Generic types can't be generated directly, because gen-gen needs concrete type arguments. List concrete instantiations in a `ConcreteGenerics` tuple:

```ts
import { ApiEnvelope, Connection, UserSummary } from "./types";

type ConcreteGenerics = [
  ApiEnvelope<UserSummary>,
  Connection<UserSummary>,
];
```

This generates `generateUserSummaryApiEnvelope` and `generateUserSummaryConnection`. The function name is derived from the type arguments and the generic type name.

The import has no `type` on purpose. With `import type`, gen-gen also looks for a generator for `ApiEnvelope` itself and warns that it skipped it, which `--fail-on-warn` turns into an error.

## @gen-gen-ignore

Add a `@gen-gen-ignore` JSDoc tag to skip an entire type or a specific property during generation.

On a type, gen-gen skips the type and warns that it did:

```ts
/** @gen-gen-ignore */
export type InternalOnly = {
  token: string;
};
```

On a property, gen-gen writes a placeholder: `{} as T` for an object, and `undefined as unknown as T` for anything else:

```ts
export type Account = {
  id: string;
  /** @gen-gen-ignore */
  profile: {
    locale: string;
    timezone: string;
  };
  email: string;
};
```

`generateAccount` then has `profile: {} as { locale: string; timezone: string; }`. Override it in the tests that need it.
