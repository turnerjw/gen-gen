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
