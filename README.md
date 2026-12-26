# gen-gen

`gen-gen` generates Faker-based test data factories from imported TypeScript types.

Read the [docs](https://gen-gen.trnr.ca/docs) or try it in the [playground](https://gen-gen.trnr.ca/playground).

## Install

```bash
npm install -D @trnr/gen-gen typescript @faker-js/faker
```

## Quick example

Given a type like `Pokemon`, gen-gen produces:

```ts
export function generatePokemon(overrides?: GenGenDeepPartial<Pokemon> | GeneratePokemonCallbackParam): Pokemon {
  const base: Pokemon = {
    id: faker.number.int({ min: 1, max: 1000 }),
    name: faker.word.noun(),
    type: faker.word.noun(),
  };
  const generate = __genGenCreateHelper(base);
  return generate(overrides);
}
```

The types and helper functions that this uses are written into the same file.

Overrides are type-checked and merged into the generated object, so nested objects can be partial too:

```ts
const user = generateUser({ profile: { settings: { theme: "dark" } } });
```

They can also be a callback that receives nested generator helpers:

```ts
const data = generateUnnamedNestedExample(({ generateB }) => ({
  a: "Test",
  b: generateB({ d: true }),
}));
```

Types that contain themselves, such as `interface Node { children: Node[] }`, get one level of children.

## CLI

```bash
npx gen-gen --input src/data-gen.ts
```

| Option | Description |
|---|---|
| `-i, --input <path>` | Input file (default `data-gen.ts`) |
| `--cwd <path>` | Working directory to resolve `--input` |
| `--check` | Exit with code `1` if generated section is stale |
| `--dry-run` | Print resulting file instead of writing |
| `--fail-on-warn` | Fail when warnings are emitted |
| `-w, --watch` | Regenerate on changes |
| `-h, --help` | Show the help message |

## Vite plugin

```ts
import { defineConfig } from "vite";
import { genGenPlugin } from "@trnr/gen-gen/vite";

export default defineConfig({
  plugins: [
    genGenPlugin({
      input: "data-gen.ts",
      failOnWarn: true,
    }),
  ],
});
```

## Kubb plugin

To generate from an OpenAPI spec instead of TypeScript types, use [`@trnr/kubb-plugin-gen-gen`](packages/kubb-plugin/README.md) with [Kubb](https://kubb.dev).

## Input file shape

The input file imports the types you want factories for, with `import type`. gen-gen replaces everything below a comment that contains `Generated below - DO NOT EDIT`, and adds that comment at the end if it's missing.

Optional features:

- `type ConcreteGenerics = [...]` — specify concrete generic instantiations.
- `type IncludeGenerators = [...]` / `type ExcludeGenerators = [...]` — filter generated targets.
- `const FakerOverrides = { ... }` — per-field/per-type faker expressions.
- `const FakerStrategy = (context) => ...` — a fallback for fields without an override.
- `const GenGenConfig = { ... }` — generation options (see [Configuration](#configuration)).
- `@gen-gen-ignore` on types or properties — skip generation.

```ts
import { APIResponse } from "./types";
import type { Pokemon } from "./types";

type ConcreteGenerics = [APIResponse<Pokemon>];

const FakerOverrides = {
  email: () => faker.internet.email(),
  "Pokemon.id": () => faker.number.int({ min: 10000, max: 99999 }),
} as const;

/**
 * Generated below - DO NOT EDIT
 */
```

### Faker override matching

Override keys are matched in priority order:

1. `<RootType>.<path.to.field>` (e.g. `Pokemon.id`)
2. `path.to.field` (e.g. `profile.locale`)
3. Final property name (e.g. `email`)
4. The property's type as declared, then its alias, then its resolved text (e.g. `APIResponse<Pokemon>`)

Unused override keys emit warnings.

### Configuration

Use `const GenGenConfig = { ... } as const` in your input file:

```ts
const GenGenConfig = {
  deepMerge: true,
  optionalProperties: "omit",
  indexSignatures: "warn",
} as const;
```

| Option | Values | Default | Description |
|---|---|---|---|
| `deepMerge` | `true` / `false` | `true` | Merge overrides recursively instead of shallow spread |
| `optionalProperties` | `"include"` / `"omit"` | `"include"` | Include or omit optional properties in generated objects |
| `indexSignatures` | `"ignore"` / `"warn"` | `"ignore"` | Warn when index signatures are present but not materialized |

### Generic naming

Function names are built from generic arguments followed by the base type:
`B<A>` → `generateAB`, `A<B, C, D>` → `generateBCDA`.

## Type handling

- **Literal unions** (`"a" | "b"`, `1 | 2 | 3`) — `faker.helpers.arrayElement(...)`
- **Boolean literal unions** (`true | false`) — `faker.datatype.boolean()`
- **Object unions** (including discriminated) — generates one branch, selects via `faker.helpers.arrayElement(...)`
- **Mixed unions** (`string | number | { ... }`) — samples across all concrete members
- **Enums** — generated from declared member values, cast to enum type
- **Branded/opaque primitives** (`string & { __brand: "X" }`) — faker primitive value cast to alias type
- **Tuples** (`[number, string]`) — one value per element, optional and rest elements included
- **`Map` and `Set`**, also read-only — a real one with one to three entries
- **Other instances** (`Promise`, `URL`, `Uint8Array`) — `{} as T`, so set them with an override

## API

```ts
import { generateDataFile } from "@trnr/gen-gen";

const result = await generateDataFile({
  input: "data-gen.ts",
  cwd: process.cwd(),
  write: true,
  failOnWarn: false,
});

result.changed;      // whether the file was modified
result.warnings;     // any warnings emitted
result.content;      // the full file content
result.watchedFiles; // files that should trigger regeneration
```

## Development

See [CONTRIBUTING.md](./CONTRIBUTING.md) for what you need to install.

```bash
bun run build
bun run typecheck
bun run test
```
