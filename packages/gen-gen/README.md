# gen-gen

Generate Faker-based test data factories from your TypeScript types. You write the types, gen-gen writes the boilerplate.

gen-gen is a **code generator**, not a runtime library. It reads your TypeScript source at build time and writes plain functions into your codebase. The generated code needs only Faker at runtime: no gen-gen, no special test harness, no reflection. The generated code is regular TypeScript that you can read, debug, and version control.

## Why gen-gen?

Every time you add a field to a type, you update every test fixture that uses it. If `User` gains a `preferences` object, you might touch 30 test files. The tests don't care about preferences, but TypeScript demands a complete object.

**Without gen-gen:**

```ts
test("admin users see the settings link", () => {
  const user: User = {
    id: "user-2",
    name: "Bob",
    email: "bob@example.com",
    role: "admin",
    avatar: "https://example.com/avatar.png",
    preferences: { theme: "dark", locale: "en-US" },
    createdAt: "2024-01-01T00:00:00Z",
  };
  expect(hasSettingsLink(user)).toBe(true);
});
```

**With gen-gen:**

```ts
test("admin users see the settings link", () => {
  const user = generateUser({ role: "admin" });
  expect(hasSettingsLink(user)).toBe(true);
});
```

Add `bio: string` to `User`. Re-run `npx gen-gen`. Zero test changes. Each test declares only the fields it cares about.

## Install

```bash
npm install --save-dev @trnr/gen-gen @faker-js/faker
```

`typescript` (^5.9.3) is a peer dependency and must be installed in your project.

## Getting started

### 1. Define your types

```ts
// src/types.ts
export type User = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member";
};
```

### 2. Create your generator file

Create a `data-gen.ts` file that imports the types you want generators for. Use **type-only imports** to tell gen-gen which types to target.

```ts
// src/data-gen.ts
import type { User } from "./types";

/**
 * Generated below - DO NOT EDIT
 */
```

gen-gen replaces everything below the marker comment and leaves what's above it alone. If there is no marker, gen-gen adds one at the end of the file.

### 3. Run gen-gen

```bash
npx gen-gen --input src/data-gen.ts
```

gen-gen reads the type imports, generates a `generateUser` function, and writes it into your `data-gen.ts` file.

### 4. Use it in a test

```ts
import { generateUser } from "./data-gen";

test("displays the user name", () => {
  const user = generateUser();
  // user has all fields filled with random data
  expect(renderName(user)).toBeTruthy();
});
```

### 5. Override only what matters

Pass overrides as a partial object. Everything else stays random.

```ts
test("admin users see the settings link", () => {
  const admin = generateUser({ role: "admin" });
  expect(admin.role).toBe("admin");
  // name, email, id are all still random
});
```

## Using your generators

### Basic usage

Call the generator with no arguments for a fully random object:

```ts
const user = generateUser();
```

Every call returns fresh random data.

### Partial overrides

Pass a partial object to pin specific fields. Overrides are type-safe -- TypeScript will error if you pass a field that doesn't exist on the type, at any depth.

```ts
const admin = generateUser({ role: "admin" });
```

### Deep merge

When your type has nested objects, overrides are deep-merged by default. You only need to specify the nested fields you care about.

```ts
const user = generateUserProfile({
  profile: { settings: { theme: "dark" } },
});
// profile.settings.theme is "dark"
// profile.settings.locale is still random
// profile.name is still random
```

TypeScript accepts a partial object wherever the merge can always fill in the rest. Other values have to be whole:

- **Arrays, functions and instances**, such as a date, a `Map`, a `URL` or an object of your own class, replace the generated value and stay the same object.
- **Objects that can be `null`, `undefined` or something else** may have no generated object to merge into. Pass a whole one, such as `{ address: generateAddress({ city: "Oslo" }) }`.
- **Unions of objects** may have generated another variant. Fields that every variant has can be set alone. For anything else, pass a whole variant.

Only plain objects merge. Give a nested instance all of its fields, because nothing fills in the rest and TypeScript can't always tell it from a partial object. Where an expression in `FakerOverrides` makes an instance, such as `() => new Money()`, a partial object replaces it, and there is no nested helper for it.

An instance as the whole override, as in `generateUser(new User())`, gives its own fields to a new plain object. gen-gen fills in the ones it doesn't have.

Deep merge is enabled by default and can be disabled with `GenGenConfig` (see [Configuration](#gengenconfig)).

### Callback overrides with nested helpers

For more control over nested objects, pass a callback instead of a plain object. The callback receives a typed helper for each property that holds an object, and each helper takes a callback of its own.

```ts
const draft = generateCheckoutDraft(({ generateShipping }) => ({
  shipping: generateShipping(({ generateAddress }) => ({
    address: generateAddress({ city: "Portland" }),
    instructions: "Leave at door",
  })),
}));
```

For array items with object elements, you also get `generate{PropertyName}Item` and `generate{PropertyName}Items`:

```ts
const draft = generateCheckoutDraft((helpers) => ({
  items: [
    helpers.generateItemsItem({ quantity: 3 }),
    helpers.generateItemsItem({ quantity: 1 }),
  ],
}));
```

Within one call, these helpers start from the same random item, so items differ only where you override them. For a tuple, that is its first object.

### Union types

gen-gen handles union types automatically:

- **String/numeric literal unions** (`"idle" | "loading" | "error"`) -- picks a random member
- **Discriminated unions** (`{ kind: "user"; ... } | { kind: "order"; ... }`) -- picks a random variant
- **Nullable types** (`string | null`) -- randomly chooses between the value and `null`. A union with more members, such as `"a" | "b" | null`, is never `null`

To pin a value, override it:

```ts
const example = generateApiResponse({ status: "error" });
```

### Types that contain themselves

A type that contains itself, directly or through other types, has one level of children. After that, lists, Maps and Sets are empty, optional tuple elements are left out, values that can be `null` or `undefined` are, and unions pick a member that doesn't lead back. For more levels, build them with overrides:

```ts
// interface Category { name: string; children: Category[] }
const category = generateCategory({
  children: [generateCategory({ name: "Shoes" })],
});
```

## CLI

```bash
gen-gen [options]
```

| Flag | Short | Description |
|---|---|---|
| `--input <path>` | `-i` | Path to the generator source file. Default: `data-gen.ts` |
| `--cwd <path>` | | Working directory used to resolve `--input` |
| `--check` | | Exit with code 1 if the generated section is out of date. Does not write. |
| `--dry-run` | | Print the resulting file content to stdout without writing. |
| `--fail-on-warn` | | Exit with an error if generation produces any warnings. |
| `--watch` | `-w` | Watch for file changes and regenerate automatically. |
| `--help` | `-h` | Show the help message. |

### Examples

```bash
# Single run
npx gen-gen --input src/data-gen.ts

# CI freshness check
npx gen-gen --input src/data-gen.ts --check --fail-on-warn

# Preview without writing
npx gen-gen --input src/data-gen.ts --dry-run

# Watch mode
npx gen-gen --input src/data-gen.ts --watch
```

## Vite plugin

```ts
import { defineConfig } from "vite";
import { genGenPlugin } from "@trnr/gen-gen/vite";

export default defineConfig({
  plugins: [
    genGenPlugin({
      input: "src/data-gen.ts",
      failOnWarn: true,
    }),
  ],
});
```

The plugin runs gen-gen during `vite dev` and `vite build`, and watches for type changes during development.

## Programmatic API

```ts
import { generateDataFile } from "@trnr/gen-gen";

const result = await generateDataFile({
  input: "src/data-gen.ts",
  cwd: process.cwd(),
  write: true,
  failOnWarn: false,
});

result.changed;      // whether the file was modified
result.warnings;     // any warnings emitted
result.content;      // the full file content
result.watchedFiles; // files that should trigger regeneration
```

### GenerateOptions

| Option | Type | Default | Description |
|---|---|---|---|
| `input` | `string` | `"data-gen.ts"` | Path to the generator source file |
| `cwd` | `string` | `process.cwd()` | Working directory to resolve input from |
| `write` | `boolean` | `true` | Whether to write the result back to the file |
| `failOnWarn` | `boolean` | `false` | Throw if generation emits warnings |
| `languageService` | `ts.LanguageService` | none | Supplies the TypeScript program to read types from |

## Configuration

gen-gen is configured entirely inside your `data-gen.ts` file. There are no separate config files.

### Faker overrides

Override the default Faker expression for specific properties:

```ts
const FakerOverrides: TypedFakerOverrides = {
  "User.id": () => faker.string.uuid(),
  "User.createdAt": () => faker.date.recent().toISOString(),
  email: () => faker.internet.email(),
};
```

gen-gen writes `TypedFakerOverrides` into your file. It completes the keys that exist.

#### Key matching priority

1. `TypeName.property.nested.path` -- full path from root type
2. `property.nested.path` -- path without the type prefix
3. `propertyName` -- just the leaf property name
4. Declared type text (the literal type annotation)
5. Type alias name
6. Resolved type text, which is `import("./types").Status` for a type `data-gen.ts` doesn't import

All matching is case-insensitive and whitespace is stripped.

#### Value formats

- **Arrow functions (no params)** -- body is inlined: `"User.id": () => faker.string.uuid()`
- **Arrow functions (with `faker` param)** -- called with faker instance: `"User.id": (faker) => faker.string.uuid()`
- **Property access** -- called automatically: `"User.id": faker.string.uuid`
- **Anything else** -- inserted as you wrote it, quotes included: `"User.role": "admin"`

### Faker strategies

For project-wide conventions, define a `FakerStrategy` function. It runs as a fallback for every property without a direct `FakerOverrides` match.

```ts
type Strategy = (
  context: import("@trnr/gen-gen").FakerStrategyContext,
) => import("@trnr/gen-gen").FakerStrategyResult | undefined;

const FakerStrategy: Strategy = (context) => {
  if (context.propertyName === "email") {
    return () => faker.internet.email();
  }
  if (context.propertyName === "id" && context.typeText === "string") {
    return () => faker.string.uuid();
  }
  return undefined;
};
```

gen-gen runs this function on its own while it generates, so it must be plain JavaScript that uses nothing outside itself. Put its types on the variable, as above. If there's a type inside the function, gen-gen skips the whole strategy without a warning.

Priority order: `FakerOverrides` > `FakerStrategy` > built-in type defaults.

### GenGenConfig

```ts
const GenGenConfig = {
  deepMerge: true,
  optionalProperties: "include",
  indexSignatures: "ignore",
} as const;
```

| Option | Values | Default | Description |
|---|---|---|---|
| `deepMerge` | `true` / `false` | `true` | Merge overrides recursively instead of shallow spread |
| `optionalProperties` | `"include"` / `"omit"` | `"include"` | Include or omit optional properties in generated objects |
| `indexSignatures` | `"ignore"` / `"warn"` | `"ignore"` | Warn when index signatures are present but not materialized |

### Type filters

```ts
// Only generate for these types
type IncludeGenerators = [Account, Session];

// Exclude specific types
type ExcludeGenerators = [InternalType];
```

### Concrete generics

Generic types need concrete type arguments:

```ts
import { ApiEnvelope, Connection, UserSummary } from "./types";

type ConcreteGenerics = [
  ApiEnvelope<UserSummary>,
  Connection<UserSummary>,
];
```

This generates `generateUserSummaryApiEnvelope` and `generateUserSummaryConnection`. With `import type`, gen-gen also warns that it skipped the generic types themselves.

### @gen-gen-ignore

Skip an entire type or a specific property:

```ts
/** @gen-gen-ignore */
export type InternalOnly = { token: string };

export type Account = {
  id: string;
  /** @gen-gen-ignore */
  profile: { locale: string; timezone: string };
  email: string;
};
```

## Type handling

- **Literal unions** (`"a" | "b"`, `1 | 2 | 3`) -- `faker.helpers.arrayElement(...)`
- **Boolean literal unions** (`true | false`) -- `faker.datatype.boolean()`
- **Object unions** (including discriminated) -- generates one branch, selects via `faker.helpers.arrayElement(...)`
- **Mixed unions** (`string | number | { ... }`) -- samples across all concrete members
- **Enums** -- generated from declared member values, cast to enum type
- **Branded/opaque primitives** (`string & { __brand: "X" }`) -- faker primitive value cast to alias type
- **Tuples** (`[number, string]`) -- one value per element: `[faker.number.int(...), faker.word.noun()]`. Optional and rest elements have one too, but `optionalProperties: "omit"` leaves optional ones out
- **`Map` and `Set`**, also `ReadonlyMap` and `ReadonlySet` -- a real one with one to three entries, or fewer if some are equal
- **Other instances** -- `{} as T` for types with a member such as `[Symbol.iterator]`, and for built-in ones that hold such a type: `Promise`, `RegExp`, `Uint8Array`, `URL`. Set them with an override
- **Members named by your own symbols, and `#private` ones** -- left out, and the object is cast to its type
- **Types that contain themselves** (`interface Node { children: Node[] }`) -- one level of children, then `[]`, an empty `Map` or `Set`, `null` or `undefined`. A type without a finite value (`interface A { a: A }`) ends in `{} as A`

The generated code names an enum or branded type that `data-gen.ts` doesn't import as `import("./types").Status`. For the short name, import it without `type`: `import { Status } from "./types"`.

A type that nothing exports has no such name. The generated code then uses the bare name, which doesn't compile, so export the type.

## Troubleshooting

### `Skipped imported type "X": generic type requires ConcreteGenerics entry`

A generic type like `ApiEnvelope<T>` needs a concrete instantiation, and an import without `type`:

```ts
import { ApiEnvelope } from "./types";

type ConcreteGenerics = [ApiEnvelope<User>];
```

### `Unused faker overrides: X`

A key in `FakerOverrides` didn't match any property. Check for typos or renamed types.

### `Ignored FakerOverrides: expected an object literal`

`FakerOverrides` must be an inline object literal. It can't be a reference to another variable.

### `Maximum call stack size exceeded` from a generated function

gen-gen 0.2.0 and older wrote functions that never returned for types that contain themselves. Update gen-gen and run it again. If it still happens, look for an override that calls the generator it belongs to.

### Debug workflow

1. **Preview output** -- `--dry-run` to inspect without writing
2. **CI checks** -- `--check --fail-on-warn` to catch stale generators
3. **Watch diagnostics** -- `GEN_GEN_WATCH_DIAGNOSTICS=1` to see what triggered regeneration

## License

MIT
