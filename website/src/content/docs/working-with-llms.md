---
title: Working with LLMs
summary: Use AI coding agents to write tests with gen-gen generators instead of hand-written fixtures.
keywords: [llm, ai, claude, copilot, agent, skill]
---

The gen-gen repository has an agent skill that teaches AI coding assistants how to use your generators. Instead of hand-writing object literals, the AI will use `generateX()` functions with targeted overrides.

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

The skill's files are in the gen-gen repository, under [`skills/test-with-gen-gen/`](https://github.com/turnerjw/gen-gen/tree/main/skills/test-with-gen-gen).

### Claude Code

Copy the skill from GitHub into your project. The npm package doesn't include it.

```bash
git clone --depth 1 https://github.com/turnerjw/gen-gen.git /tmp/gen-gen
mkdir -p .claude/skills
cp -r /tmp/gen-gen/skills/test-with-gen-gen .claude/skills/
```

Claude Code finds it there by itself.

### Other agents

The skill files are standard markdown. Point any AI agent at `SKILL.md` for the workflow overview and `REFERENCE.md` for the full API surface (`FakerOverrides`, `FakerStrategy`, `GenGenConfig`, CLI flags, Vite plugin).

## Skill contents

| File | Purpose |
|---|---|
| `SKILL.md` | Workflow guide — how to find, create, and use generators |
| `REFERENCE.md` | API reference — all configuration options, CLI flags, and patterns |
