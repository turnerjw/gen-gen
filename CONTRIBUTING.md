# Contributing to gen-gen

## Prerequisites

- **Bun** (the version in `.bun-version`, which CI uses) -- runtime, package manager, and test runner
- **Node.js** >= 18 -- required by some tooling (Changesets, TypeScript CLI)
- **Blood** 0.0.23 -- compiles the generator core. Install it from the [Blood repository](https://github.com/anomalyco/blood#get-started)
- **Clang and `wasm-ld`** -- link the core to WebAssembly. On macOS, run `brew install llvm lld`. On Debian or Ubuntu, run `apt install clang lld`
- **TypeScript** >= 5.9.3 -- listed as a peer dependency in `packages/gen-gen/package.json`

## Getting started

```bash
git clone https://github.com/turnerjw/gen-gen.git
cd gen-gen
bun install
bun run build          # compile packages/gen-gen → dist/
bun run test           # run the full test suite
bun run typecheck      # strict TypeScript check
```

## Project structure

This is a Bun workspaces monorepo. Root `package.json` declares two workspaces:

```
gen-gen/
  blood/                  # the generator core, written in Blood
    core/                 # names, overrides, emitted code, how values end, edits to the user's file, when watch mode runs
    wasm/                 # the WebAssembly exports and the JavaScript imports they need
  packages/gen-gen/       # the main npm package (library + CLI + Vite plugin)
    src/
      generator.ts        # reads and writes data-gen.ts
      generate-source.ts  # finds types, overrides and settings, and runs the core
      type-reader.ts      # describes TypeScript types to the core
      type-text.ts        # writes types as data-gen.ts can name them
      core.ts             # calls the WebAssembly core
      core-file.ts        # reads core.wasm from disk
      internal.ts         # what the Kubb plugin imports
      cli.ts              # CLI entry point (thin wrapper)
      cli-core.ts         # CLI argument parsing, watch mode runtime
      vite-plugin.ts      # Vite plugin factory
      watch-schedule.ts   # starts runs for both watch modes, as the core says
      watch-generator.ts  # generates again and again, keeping parsed files
      index.ts            # public API re-exports
    test/                 # bun:test test suites
    example/              # example fixture projects (basic, unions, generics, etc.)
    dist/                 # compiled output (git-ignored)
  packages/kubb-plugin/   # the npm package with the Kubb plugin
    src/
      plugin.ts           # options and names
      templates.ts        # collects what Kubb passes and writes the files
      operations.ts       # what to generate for an operation
      schemas.ts          # follows references, merges allOf, finds schemas that contain themselves
      schema-reader.ts    # describes OpenAPI schemas to the core
      scalars.ts          # Faker expressions for formats, limits and patterns
      values.ts           # runs the core
      code.ts             # the functions around the core's values
    test/                 # real Kubb builds of the specs in test/fixtures
  website/                # docs and playground (TanStack Router + Tailwind)
  scripts/                # one-off automation scripts
  .changeset/             # Changesets config and pending changesets
  .github/workflows/      # CI and Release GitHub Actions
```

## How a file is generated

TypeScript reads types and Blood writes code. `generate-source.ts` finds the types, overrides and settings in `data-gen.ts` and passes them to the core as JSON. The core then asks for one type at a time, through the `Host` service in `blood/core/types.blood`, and returns the whole new file.

The website's playground runs `generate-source.ts` and the core in the browser, so neither it nor what it imports may use Node's modules. `generator.ts` and `core-file.ts` do that part.

The core describes each function's value as a tree before it writes any code. `blood/core/value.blood` then finds the calls that lead back to their own function and gives them a way to end: `__genGenNested(() => value, () => end)` uses `end` inside another such `value`. Files without such calls don't get that helper. Types without a function of their own are written one level into themselves instead. `value_tests.blood` checks that three functions that call each other in any way end, also through tuples, and `emit_tests.blood` checks random types.

A `Map` is a list of tuples of a key and a value, and a `Set` is a list, so they end like arrays. Below a choice, TypeScript may expect the type of another choice, and then takes `[a, b]` for an array. There the core writes `__genGenTuple(a, b)` and `"a" as const`. Files without such places don't get that helper.

Three rules keep the output stable:

- **Resolve types late.** TypeScript lists a union's members in the order it first resolved them. Resolving a type before the core asks for it can reorder the generated file.
- **Never write a full path.** The same project must give the same file on every machine. `type-text.ts` names types that `data-gen.ts` doesn't import by the specifier TypeScript would import them with, such as `import("./types").Status`. It relies on parts of TypeScript that aren't public API, so check it when you update TypeScript.
- **Match JavaScript's strings.** Sorting, trimming and lower-casing in `blood/core/text.blood` follow JavaScript's rules, not Blood's.

The Kubb plugin uses the same core. Its `schema-reader.ts` takes the place of `type-reader.ts` and answers with expressions where a schema says more than a type, such as `faker.internet.email()` for `format: email`. The core writes only lists of one to three items, objects up to eight levels deep, and one object per function. Anything else is a hole in the first run that a further run of the core fills, which `values.ts` explains.

## When watch mode runs

`blood/core/watch.blood` decides when the CLI and the Vite plugin generate. `watch_tests.blood` checks every state it can reach together with a model of its host: runs never overlap, nothing restarts after closing, and a run starts after every change. If you change the scheduler, or what `cli-core.ts` and `vite-plugin.ts` do around it, change the model too.

## Development workflow

**Blood core:**

```bash
bun run test:core                                   # check, lint and test the core
bun run --filter @trnr/gen-gen build:core           # compile it to WebAssembly
```

`bun run build` and `bun run test` compile the core first.

**Watch mode (library):**

```bash
bun run dev
```

This runs `tsc --watch` on `packages/gen-gen` and the website dev server in parallel.

**Website:**

```bash
bun run web:dev
```

`dev` and `build` first compile the core for the playground and generate the homepage's demo from `website/src/demo/types.ts`. Vercel has neither Blood nor Clang, so `website/scripts/vercel-build.sh` installs both there.

**Run tests:**

```bash
bun run test
```

Tests use `bun:test`. They are fixture-based: each test creates a temporary directory under `.tmp/`, writes type files and a `data-gen.ts` stub, runs `generateDataFile()`, and asserts on the output. Temp directories are cleaned up in `afterEach`.

**Typecheck:**

```bash
bun run typecheck
```

**Full quality check (library + website):**

```bash
bun run check
```

This runs the core's tests, then the library's and the website's typecheck and tests, and the website build.

## Making changes

### Branch conventions

Create a feature branch off `main`. There is no enforced naming scheme, but descriptive names help (e.g., `fix-enum-override`, `add-plural-helpers`).

### Adding a changeset

If your change affects the published `@trnr/gen-gen` package (bug fix, new feature, breaking change), add a changeset:

```bash
bun run changeset
```

Follow the prompts to select the package and semver bump level (`patch`, `minor`, or `major`). This creates a markdown file in `.changeset/` -- commit it with your changes.

Changesets are **not required** for docs-only, test-only, or internal tooling changes.

## Testing guidelines

Tests live in `packages/gen-gen/test/`. The test files map to source modules:

| Test file | What it covers |
|---|---|
| `generator.test.ts` | Core generation: type parsing, code emission, overrides, strategies, config, warnings |
| `parity.test.ts` | The same output as published 0.2.0 on random input, from one run and from watch mode. `PARITY_CASES=500` searches further, and `PARITY_SEED` repeats a failure |
| `recursive-types.test.ts` | Types that contain themselves, with random types whose values are checked. `RECURSION_CASES=400` searches further, and `RECURSION_SEED` repeats a failure |
| `collections.test.ts` | Tuples, Maps, Sets and members named by symbols, with random types that are type-checked and run. `COLLECTION_CASES=400` searches further, and `COLLECTION_SEED` repeats a failure |
| `override-types.test.ts` | Which overrides type-check, with `tsc` and the language service |
| `instance-overrides.test.ts` | Class instances in overrides and in generated values, and plain objects from other realms |
| `type-imports.test.ts` | Types that `data-gen.ts` doesn't import: the same output in every folder, and on Windows |
| `cli-core.test.ts` | Argument parsing, `--check`/`--dry-run` behavior |
| `cli-watch.test.ts` | Watch mode: debounce, watcher refresh, diagnostics |
| `watch-disk.test.ts` | Watch mode on real files, with the CLI running under Node |
| `watch-schedule.test.ts` | The code that carries out what the core's scheduler says |
| `vite-plugin.test.ts` | Plugin lifecycle: `buildStart`, `configureServer`, watch file tracking |

### How to write a new test

1. Use `createFixture({ ... })` to set up a temp directory with `types.ts` and `data-gen.ts` files.
2. Call `generateDataFile({ cwd, write: false })` to get the result without writing to disk.
3. Assert on `result.content`, `result.changed`, and `result.warnings`.
4. Temp directories are created under `.tmp/` and automatically removed after each test.

Example:

```ts
test("handles my new case", async () => {
  const cwd = await createFixture({
    "types.ts": `export type Foo = { bar: string };`,
    "data-gen.ts": `
import type { Foo } from "./types";

/**
 * Generated below - DO NOT EDIT
 */
`,
  });

  const result = await generateDataFile({ cwd, write: false });
  expect(result.content).toContain("export function generateFoo(");
});
```

## PR expectations

### What a good PR looks like

- Focused on one logical change.
- Includes a changeset if user-facing.
- Includes or updates tests for any behavior change.
- Passes all CI checks locally before pushing (`bun run typecheck && bun run test && bun run build`).

### CI checks that must pass

The `CI` workflow runs on every PR to `main`:

1. **Quality Gates** -- `bun run typecheck`, `bun run test`, `bun run build`
2. **Changeset Required** -- `changeset status` verifies a changeset is present for user-facing PRs (runs only on PRs, not pushes to `main`)

Both jobs must pass before merge.
