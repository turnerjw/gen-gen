# gen-gen Reference

## data-gen.ts file structure

```ts
import type { User, Order } from "./types";
// Generics: import without `type`. Enums and branded types too, or generated code says import("./types").Status
import { APIResponse, Status } from "./types";
import { faker } from "@faker-js/faker";

// Optional: concrete instantiations of generic types
type ConcreteGenerics = [APIResponse<User>];

// Optional: filter which types get generators
type IncludeGenerators = [User, Order];
type ExcludeGenerators = [InternalType];

// Optional: customize faker values per field
const FakerOverrides: TypedFakerOverrides = {
  "User.id": () => faker.string.uuid(),
  email: () => faker.internet.email(),
};

// Optional: global fallback for property patterns. Plain JavaScript that uses nothing outside
// itself: with a type inside the function, gen-gen silently skips it
type Strategy = (
  context: import("@trnr/gen-gen").FakerStrategyContext,
) => import("@trnr/gen-gen").FakerStrategyResult | undefined;

const FakerStrategy: Strategy = (context) => {
  if (context.propertyName === "id" && context.typeText === "string") {
    return () => faker.string.uuid();
  }
  return undefined;
};

// Optional: control generation behavior
const GenGenConfig = {
  deepMerge: true,
  optionalProperties: "include",
  indexSignatures: "ignore",
} as const;

/**
 * Generated below - DO NOT EDIT
 */
// ... generated code appears here
```

## FakerOverrides

Customize the faker expression for specific properties. Matching priority (first wins):

1. `TypeName.property.nested.path` (e.g., `User.profile.settings.theme`)
2. `property.nested.path` (e.g., `profile.settings.theme`)
3. `propertyName` (e.g., `theme`)
4. Declared type text (e.g., `"string"`)
5. Type alias name (e.g., `UserId`)
6. Resolved type text

Value formats:
- `() => faker.string.uuid()` — arrow function, inlined
- `(faker) => faker.string.uuid()` — called with faker instance
- `faker.string.uuid` — property access, auto-invoked
- Anything else is inserted as written, quotes included: `"User.role": "admin"`

## FakerStrategy

Project-wide fallback function. Receives context about each property:

- `rootTypeText` — name of root type being generated
- `propertyPath` — array from root to this property
- `propertyName` — leaf property name
- `typeText` — resolved TypeScript type, such as `import("./types").Status` if data-gen.ts doesn't import it
- `aliasTypeText` — type alias name if it exists

Return a faker function (e.g., `() => faker.string.uuid()`) or `undefined` to use defaults.

## GenGenConfig options

| Option | Default | Description |
|---|---|---|
| `deepMerge` | `true` | Recursively merge plain objects into base objects, and accept partial nested objects. Instances replace the generated value |
| `optionalProperties` | `"include"` | `"include"` generates values, `"omit"` skips them |
| `indexSignatures` | `"ignore"` | `"ignore"` skips them, `"warn"` emits warnings |

## Type filtering

```ts
// Only generate for these types
type IncludeGenerators = [User, Order];

// Generate for all imported types except these
type ExcludeGenerators = [InternalType];
```

## Generic types

Declare concrete instantiations:

```ts
type ConcreteGenerics = [APIResponse<User>, APIResponse<Order>];
```

Generates `generateUserAPIResponse()`, `generateOrderAPIResponse()`.

## Tuples, Maps, Sets and other instances

- `[number, string]` gets one value per element, also for optional and rest elements.
- `Map` and `Set`, also read-only, are real ones with one to three entries.
- Overrides reach what is inside by the path of the property (`Team.users.email` for `users: Map<string, User>`) or by type name.
- Dates, arrays, tuples, Maps and Sets have no generator of their own. Import the type that holds them.
- Other instances, such as `Promise`, `URL` and `Uint8Array`, are `{} as T`. Set them: `URL: () => new URL(faker.internet.url())`.

## Types that contain themselves

`interface Category { name: string; children: Category[] }` gets one level of children. Below that, lists, Maps and Sets are empty and nullable or optional values are `null` or `undefined`. For more levels, nest the calls: `generateCategory({ children: [generateCategory()] })`.

## Ignoring types or properties

```ts
/** @gen-gen-ignore */
export type Secret = { token: string };

export type Account = {
  id: string;
  /** @gen-gen-ignore */
  internalMeta: { ... };
};
```

## CLI flags

| Flag | Short | Description |
|---|---|---|
| `--input <path>` | `-i` | Path to data-gen file (default: `data-gen.ts`) |
| `--watch` | `-w` | Watch and regenerate on changes |
| `--check` | | Exit 1 if output is stale (for CI) |
| `--dry-run` | | Print to stdout without writing |
| `--fail-on-warn` | | Exit with error on warnings |
| `--cwd <path>` | | Working directory |

## Vite plugin

```ts
import { genGenPlugin } from "@trnr/gen-gen/vite";

export default defineConfig({
  plugins: [genGenPlugin({ input: "src/data-gen.ts" })],
});
```

Automatically regenerates during `vite dev` and `vite build`.
