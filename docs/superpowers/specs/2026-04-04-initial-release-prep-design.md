# Initial Release Preparation

Three changes to finalize gen-gen for its first public release.

## 1. FakerStrategy API: strings to functions

### Problem

`FakerOverrides` values are real faker functions (`() => faker.string.uuid()`), parsed via AST. `FakerStrategy` returns raw strings (`{ expression: "faker.string.uuid()", invokeMode: "raw" }`), parsed via runtime code evaluation. The inconsistency is confusing.

### Design

Change `FakerStrategy` to return the same value format as `FakerOverrides`: actual faker functions or `undefined`.

**Before:**
```ts
const FakerStrategy = (ctx: FakerStrategyContext) => {
  if (ctx.propertyName === "id") return { expression: "faker.string.uuid()", invokeMode: "raw" };
  return undefined;
};
```

**After:**
```ts
const FakerStrategy = (ctx: FakerStrategyContext) => {
  if (ctx.propertyName === "id") return () => faker.string.uuid();
  return undefined;
};
```

### Changes

**Types (`generator.ts`):**
- `FakerStrategyResult` changes from `FakerOverrideInput | { expression: string; invokeMode?: "raw" | "call" | "callWithFaker" }` to `FakerOverrideInput` (which is `string | ((faker: typeof import("@faker-js/faker").faker) => unknown)`)
- `FakerStrategyHook` return type updates accordingly
- Remove the `{ expression, invokeMode }` object variant from `FakerStrategyResult`

**`collectFakerStrategy` (`generator.ts`):**
- The outer strategy function still needs runtime evaluation because it contains conditional logic (`if ctx.path === "id"`). What changes is the **return type** — it now returns faker functions instead of `{ expression, invokeMode }` objects.

**`toFakerOverrideSpecFromStrategy` (`generator.ts`):**
- Remove the `typeof result === "object" && "expression" in result` branch (the `{ expression, invokeMode }` object variant)
- The function simplifies to just calling `toFakerOverrideSpec(result, "<strategy>")`, which already handles function inputs via `.toString()` + parameter count detection

**Exports (`index.ts`):**
- `FakerStrategyResult` type export narrows to the new type

**Tests (`generator.test.ts`):**
- Update all FakerStrategy test fixtures to return functions instead of `{ expression, invokeMode }` objects

**Docs/skill:**
- Update `skills/test-with-gen-gen/REFERENCE.md` FakerStrategy section
- Update `packages/gen-gen/README.md` FakerStrategy examples
- Update existing changeset message if it references FakerStrategy
- Update website docs that reference FakerStrategy: `getting-started.md`, `configuration.md`, `api.md`, `examples.md`, `vite-plugin.md`

## 2. Website docs: Working with LLMs

### Problem

gen-gen ships a skill for AI-assisted test writing (`skills/test-with-gen-gen/`), but the website docs don't mention it. Users won't discover it.

### Design

Add a "Working with LLMs" page to the website docs at `website/src/content/docs/working-with-llms.md`.

**Content:**
- What the skill provides (teaches AI agents to use gen-gen generators instead of hand-written fixtures)
- How to install it (copy skill files, configure in Claude Code / other agents)
- Link to the skill files in the repo
- Brief example of what the AI produces when using the skill

No changes to the skill itself — just documentation pointing to it.

## 3. Release CI: idiomatic Changesets setup

### Problem

The release PR (`changeset-release/main`) doesn't get CI checks. `release.yml` duplicates quality gates (typecheck, test, build) that CI already runs on every merged PR. The setup works but is redundant and non-standard.

### Design

Align with the idiomatic `changesets/action` pattern:

**`release.yml` changes:**
- Remove duplicate typecheck/test/build steps
- Add `concurrency: ${{ github.workflow }}-${{ github.ref }}`
- Keep `GITHUB_TOKEN` (no PAT needed)
- The workflow becomes: checkout, setup bun, install, configure npm auth, `changesets/action` (version + publish)
- The release PR not receiving CI checks is expected — each individual PR already passed CI before merging to main

**`ci.yml`:**
- No changes needed. Already skips changeset-required on `changeset-release/main` (line 39).
