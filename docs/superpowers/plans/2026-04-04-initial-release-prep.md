# Initial Release Preparation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finalize gen-gen for initial public release — fix FakerStrategy API, add LLM docs, and clean up release CI.

**Architecture:** Three independent workstreams that can execute in parallel worktrees: (1) FakerStrategy API change with tests and doc updates, (2) new "Working with LLMs" website page, (3) idiomatic Changesets CI setup.

**Tech Stack:** TypeScript, Bun test runner, GitHub Actions, Changesets, TanStack Router (website)

---

## Workstream A: FakerStrategy API — strings to functions

### Task A1: Update FakerStrategy types in generator.ts

**Files:**
- Modify: `packages/gen-gen/src/generator.ts:14-20` (type definitions)
- Modify: `packages/gen-gen/src/generator.ts:1482-1492` (`toFakerOverrideSpecFromStrategy`)

- [ ] **Step 1: Write failing test — FakerStrategy returns arrow function**

Add a new test in `packages/gen-gen/test/generator.test.ts` after the existing FakerStrategy tests:

```ts
test("applies FakerStrategy that returns arrow functions instead of expression objects", async () => {
  const cwd = await createFixture({
    "types.ts": `
export type User = {
  id: string;
  email: string;
  age: number;
};
`,
    "data-gen.ts": `
import type { User } from "./types";

const FakerStrategy = (ctx) => {
  if (ctx.rootTypeText === "User" && ctx.path === "id") {
    return () => faker.string.uuid();
  }
  if (ctx.path === "email") {
    return () => faker.internet.email();
  }
  return undefined;
};

/**
 * Generated below - DO NOT EDIT
 */
`,
  });

  const result = await generateDataFile({cwd, write: false});

  expect(result.content).toContain("id: faker.string.uuid()");
  expect(result.content).toContain("email: faker.internet.email()");
  expect(result.content).toContain("age: faker.number.int({ min: 1, max: 1000 })");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/gen-gen && bun test --filter "returns arrow functions"`
Expected: FAIL — the strategy returns a function, but `toFakerOverrideSpecFromStrategy` doesn't handle it properly through the function-extraction path.

- [ ] **Step 3: Update types and implementation**

In `packages/gen-gen/src/generator.ts`, change the `FakerStrategyResult` type (lines 14-19):

```ts
// BEFORE
export type FakerStrategyResult =
  | FakerOverrideInput
  | {
      expression: string;
      invokeMode?: "raw" | "call" | "callWithFaker";
    };

// AFTER
export type FakerStrategyResult = FakerOverrideInput;
```

Then simplify `toFakerOverrideSpecFromStrategy` (around line 1482):

```ts
// BEFORE
function toFakerOverrideSpecFromStrategy(result: FakerStrategyResult): FakerOverrideSpec {
  if (typeof result === "object" && result !== null && "expression" in result) {
    return {
      sourceKey: "<strategy>",
      expression: result.expression,
      invokeMode: result.invokeMode ?? "raw",
    };
  }

  return toFakerOverrideSpec(result, "<strategy>");
}

// AFTER
function toFakerOverrideSpecFromStrategy(result: FakerStrategyResult): FakerOverrideSpec {
  return toFakerOverrideSpec(result, "<strategy>");
}
```

- [ ] **Step 4: Run new test to verify it passes**

Run: `cd packages/gen-gen && bun test --filter "returns arrow functions"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/gen-gen/src/generator.ts packages/gen-gen/test/generator.test.ts
git commit -m "feat: change FakerStrategy return type from expression objects to faker functions"
```

### Task A2: Update existing FakerStrategy tests

**Files:**
- Modify: `packages/gen-gen/test/generator.test.ts`

- [ ] **Step 1: Update "applies FakerStrategy from data-gen file" test**

Change the FakerStrategy in the fixture from expression objects to arrow functions:

```ts
// BEFORE (in test fixture data-gen.ts)
const FakerStrategy = (context) => {
  if (context.rootTypeText === "User" && context.path === "id") {
    return { expression: "faker.string.uuid()", invokeMode: "raw" };
  }
  if (context.path === "email") {
    return { expression: "faker.internet.email()", invokeMode: "raw" };
  }
  return undefined;
};

// AFTER
const FakerStrategy = (context) => {
  if (context.rootTypeText === "User" && context.path === "id") {
    return () => faker.string.uuid();
  }
  if (context.path === "email") {
    return () => faker.internet.email();
  }
  return undefined;
};
```

- [ ] **Step 2: Update "prioritizes FakerOverrides over FakerStrategy" test**

Same pattern — change the FakerStrategy fixture:

```ts
// BEFORE
const FakerStrategy = (context) => {
  if (context.path === "id") {
    return { expression: "faker.string.uuid()", invokeMode: "raw" };
  }
  return undefined;
};

// AFTER
const FakerStrategy = (context) => {
  if (context.path === "id") {
    return () => faker.string.uuid();
  }
  return undefined;
};
```

- [ ] **Step 3: Update "applies FakerStrategy declared as arrow function" test**

Same pattern:

```ts
// BEFORE
const FakerStrategy = (ctx) => {
  if (ctx.rootTypeText === "User" && ctx.path === "id") {
    return { expression: "faker.string.uuid()", invokeMode: "raw" };
  }
  if (ctx.path === "email") {
    return { expression: "faker.internet.email()", invokeMode: "raw" };
  }
  return undefined;
};

// AFTER
const FakerStrategy = (ctx) => {
  if (ctx.rootTypeText === "User" && ctx.path === "id") {
    return () => faker.string.uuid();
  }
  if (ctx.path === "email") {
    return () => faker.internet.email();
  }
  return undefined;
};
```

- [ ] **Step 4: Run all tests**

Run: `cd packages/gen-gen && bun test`
Expected: ALL PASS

- [ ] **Step 5: Commit**

```bash
git add packages/gen-gen/test/generator.test.ts
git commit -m "test: update FakerStrategy tests to use function return values"
```

### Task A3: Update package README, skill REFERENCE, and changeset

**Files:**
- Modify: `packages/gen-gen/README.md`
- Modify: `skills/test-with-gen-gen/REFERENCE.md`
- Modify: `packages/gen-gen/.changeset/t13-remove-type-mapping-presets.md`

- [ ] **Step 1: Update README.md FakerStrategy section**

In `packages/gen-gen/README.md`, find the "Faker strategies" section and change:

```md
<!-- BEFORE -->
const FakerStrategy = (context: FakerStrategyContext): FakerStrategyResult | undefined => {
  if (context.propertyName === "email") {
    return { expression: "faker.internet.email()", invokeMode: "raw" };
  }
  if (context.propertyName === "id" && context.typeText === "string") {
    return { expression: "faker.string.uuid()", invokeMode: "raw" };
  }
  return undefined;
};

<!-- AFTER -->
const FakerStrategy = (context: FakerStrategyContext): FakerStrategyResult | undefined => {
  if (context.propertyName === "email") {
    return () => faker.internet.email();
  }
  if (context.propertyName === "id" && context.typeText === "string") {
    return () => faker.string.uuid();
  }
  return undefined;
};
```

- [ ] **Step 2: Update REFERENCE.md FakerStrategy section**

In `skills/test-with-gen-gen/REFERENCE.md`, find the FakerStrategy example and change:

```md
<!-- BEFORE -->
const FakerStrategy = (context: FakerStrategyContext): FakerStrategyResult | undefined => {
  if (context.propertyName === "id" && context.typeText === "string") {
    return { expression: "faker.string.uuid()", invokeMode: "raw" };
  }
  return undefined;
};

<!-- AFTER -->
const FakerStrategy = (context: FakerStrategyContext): FakerStrategyResult | undefined => {
  if (context.propertyName === "id" && context.typeText === "string") {
    return () => faker.string.uuid();
  }
  return undefined;
};
```

Also update the "Return `{ expression, invokeMode }` or `undefined` to use defaults." line to:
"Return a faker function (e.g., `() => faker.string.uuid()`) or `undefined` to use defaults."

- [ ] **Step 3: Update changeset message**

In `packages/gen-gen/.changeset/t13-remove-type-mapping-presets.md`, the message references FakerStrategy. Update if needed to reflect the API change. The changeset is a major bump, so the message should mention both changes:

```md
---
"@trnr/gen-gen": major
---

Remove typeMappingPresets; use FakerStrategy in your data-gen file instead.

BREAKING: FakerStrategy now returns faker functions (e.g., `() => faker.string.uuid()`) instead of `{ expression, invokeMode }` objects.
```

- [ ] **Step 4: Commit**

```bash
git add packages/gen-gen/README.md skills/test-with-gen-gen/REFERENCE.md packages/gen-gen/.changeset/t13-remove-type-mapping-presets.md
git commit -m "docs: update FakerStrategy examples to use function return values"
```

### Task A4: Update website docs

**Files:**
- Modify: `website/src/content/docs/configuration.md`
- Modify: `website/src/content/docs/examples.md`
- Modify: `website/src/content/docs/api.md`

- [ ] **Step 1: Update configuration.md**

Find the FakerStrategy code block (around line 73) and change:

```ts
// BEFORE
const FakerStrategy = (context: FakerStrategyContext): FakerStrategyResult | undefined => {
  // Use semantic faker methods for known patterns
  if (context.propertyName === "email") {
    return { expression: "faker.internet.email()", invokeMode: "raw" };
  }
  if (context.propertyName === "id" && context.typeText === "string") {
    return { expression: "faker.string.uuid()", invokeMode: "raw" };
  }
  // Return undefined to use the default behavior
  return undefined;
};

// AFTER
const FakerStrategy = (context: FakerStrategyContext): FakerStrategyResult | undefined => {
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

Update the `FakerStrategyResult` section (around line 100-107):

```md
<!-- BEFORE -->
Return one of:

- `undefined` -- skip, use default behavior
- A string expression (inserted as raw code)
- An arrow function (same semantics as FakerOverrides values)
- An object with `{ expression: string; invokeMode?: "raw" | "call" | "callWithFaker" }`

<!-- AFTER -->
Return one of:

- `undefined` -- skip, use default behavior
- A string expression (inserted as raw code)
- An arrow function (same semantics as FakerOverrides values, e.g., `() => faker.string.uuid()`)
```

- [ ] **Step 2: Update examples.md**

Find the FakerStrategy example (around line 127) and change:

```ts
// BEFORE
const FakerStrategy = (ctx) => {
  if (ctx.propertyName === "email") {
    return { expression: "faker.internet.email()", invokeMode: "raw" };
  }
  if (ctx.propertyName === "id" && ctx.typeText === "string") {
    return { expression: "faker.string.uuid()", invokeMode: "raw" };
  }
  return undefined;
};

// AFTER
const FakerStrategy = (ctx) => {
  if (ctx.propertyName === "email") {
    return () => faker.internet.email();
  }
  if (ctx.propertyName === "id" && ctx.typeText === "string") {
    return () => faker.string.uuid();
  }
  return undefined;
};
```

- [ ] **Step 3: Update api.md**

The `api.md` file only lists `FakerStrategyResult` as an export name (line 22). No code examples to update — the type name stays the same. No changes needed.

- [ ] **Step 4: Verify website builds**

Run: `cd /Users/justinturner/Developer/gen-gen && bun run web:build`
Expected: Build succeeds

- [ ] **Step 5: Commit**

```bash
git add website/src/content/docs/configuration.md website/src/content/docs/examples.md
git commit -m "docs(website): update FakerStrategy examples to use function return values"
```

---

## Workstream B: Website docs — Working with LLMs

### Task B1: Add Working with LLMs doc page

**Files:**
- Create: `website/src/content/docs/working-with-llms.md`

- [ ] **Step 1: Create the markdown doc**

Create `website/src/content/docs/working-with-llms.md`:

```md
---
title: Working with LLMs
summary: Use AI coding agents to write tests with gen-gen generators instead of hand-written fixtures.
keywords: [llm, ai, claude, copilot, agent, skill]
---

gen-gen ships an agent skill that teaches AI coding assistants how to use your generators. Instead of hand-writing object literals, the AI will use `generateX()` functions with targeted overrides.

## What the skill does

The skill gives your AI agent context about:

- How to find existing generators in your `data-gen.ts` file
- How to add new types and regenerate
- Override patterns (partial objects, nested helpers, callbacks)
- Anti-patterns to avoid (hand-written fixtures, shared fixtures, spreading into generator output)

With the skill installed, when you ask your AI to write a test, it produces:

```ts
// AI-generated test — uses gen-gen generators
const admin = generateUser({ role: "admin" });
expect(canDeletePosts(admin)).toBe(true);
```

Instead of:

```ts
// Without the skill — hand-written fixture
const admin: User = {
  id: "1", name: "Alice", email: "a@b.com",
  role: "admin", avatar: "...", createdAt: "...",
};
expect(canDeletePosts(admin)).toBe(true);
```

## Install the skill

The skill files live in the gen-gen repo under `skills/test-with-gen-gen/`.

### Claude Code

Copy the skill directory into your project:

```bash
cp -r node_modules/@trnr/gen-gen/skills/test-with-gen-gen .claude/skills/test-with-gen-gen
```

Or reference it directly in your `CLAUDE.md`:

```md
When writing tests, follow the patterns in skills/test-with-gen-gen/SKILL.md
```

### Other agents

The skill files are standard markdown. Point any AI agent at `SKILL.md` for the workflow overview and `REFERENCE.md` for the full API surface (FakerOverrides, FakerStrategy, GenGenConfig, CLI flags, Vite plugin).

## Skill contents

| File | Purpose |
|---|---|
| `SKILL.md` | Workflow guide — how to find, create, and use generators |
| `REFERENCE.md` | API reference — all configuration options, CLI flags, and patterns |
```

- [ ] **Step 2: Commit**

```bash
git add website/src/content/docs/working-with-llms.md
git commit -m "docs(website): add Working with LLMs page"
```

### Task B2: Register the new page in docs navigation and content

**Files:**
- Modify: `website/src/lib/docs.ts`
- Modify: `website/src/lib/docs-content.ts`
- Create: `website/src/routes/docs.working-with-llms.tsx`

- [ ] **Step 1: Add nav entry in docs.ts**

In `website/src/lib/docs.ts`, add a new entry in the `docsNav` array inside the "Integration" section, after the Vite Plugin entry:

```ts
{
  title: "Working with LLMs",
  to: "/docs/working-with-llms",
  description: "Use AI coding agents to write tests with gen-gen generators.",
  sourcePath: "website/src/content/docs/working-with-llms.md",
  keywords: ["llm", "ai", "claude", "copilot", "agent", "skill"],
  section: "Integration",
},
```

- [ ] **Step 2: Add raw import in docs-content.ts**

In `website/src/lib/docs-content.ts`, add the import and mapping:

```ts
// Add import (with other imports at top)
import workingWithLlmsMd from "@/content/docs/working-with-llms.md?raw";

// Add to rawByPath object
"website/src/content/docs/working-with-llms.md": workingWithLlmsMd,
```

- [ ] **Step 3: Create route file**

Create `website/src/routes/docs.working-with-llms.tsx`:

```tsx
import {createFileRoute} from "@tanstack/react-router";

import {MarkdownDoc} from "@/components/markdown-doc";
import rawMd from "@/content/docs/working-with-llms.md?raw";

export const Route = createFileRoute("/docs/working-with-llms")({
  component: () => <MarkdownDoc raw={rawMd} />,
});
```

- [ ] **Step 4: Regenerate route tree**

Run: `cd /Users/justinturner/Developer/gen-gen && bun run web:build`
Expected: Build succeeds and `routeTree.gen.ts` includes the new route.

- [ ] **Step 5: Commit**

```bash
git add website/src/lib/docs.ts website/src/lib/docs-content.ts website/src/routes/docs.working-with-llms.tsx website/src/routeTree.gen.ts
git commit -m "docs(website): register Working with LLMs page in nav and routing"
```

---

## Workstream C: Release CI — idiomatic Changesets

### Task C1: Simplify release.yml

**Files:**
- Modify: `.github/workflows/release.yml`

- [ ] **Step 1: Rewrite release.yml**

Replace `.github/workflows/release.yml` with the idiomatic setup:

```yaml
name: Release

on:
  push:
    branches:
      - main

concurrency: ${{ github.workflow }}-${{ github.ref }}

permissions:
  contents: write
  pull-requests: write
  id-token: write

jobs:
  release:
    name: Release
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup Bun
        uses: oven-sh/setup-bun@v2
        with:
          bun-version: latest

      - name: Install dependencies
        run: bun install --frozen-lockfile

      - name: Build
        run: bun run build

      - name: Configure npm auth
        env:
          NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
        run: |
          if [ -z "$NPM_TOKEN" ]; then
            echo "NPM_TOKEN is not set" >&2
            exit 1
          fi
          echo "//registry.npmjs.org/:_authToken=${NPM_TOKEN}" > ~/.npmrc

      - name: Create Release PR or Publish
        uses: changesets/action@v1
        with:
          version: bun run changeset:version
          publish: bun run changeset:publish -- --access public --provenance
          commit: "chore: version packages"
          title: "chore: version packages"
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          NPM_CONFIG_PROVENANCE: true
```

Key changes from the current file:
- Added `concurrency` to prevent race conditions
- Removed `Pre-publish typecheck` step (CI gates this on every PR)
- Removed `Pre-publish test` step (CI gates this on every PR)
- Kept `Build` step because `changesets/action` publish needs built artifacts
- Kept `fetch-depth: 0` removed (not needed — changesets/action handles git history)

Note: `fetch-depth: 0` was in the old file for full git history. The changesets action doesn't need it for the version/publish workflow. If issues arise, add it back.

- [ ] **Step 2: Commit**

```bash
git add .github/workflows/release.yml
git commit -m "ci: simplify release workflow to idiomatic changesets setup"
```
