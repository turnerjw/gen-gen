---
"@trnr/gen-gen": minor
---

Generate the same file on every machine. Types that `data-gen.ts` doesn't import, such as enums and branded types, are now written as `import("./types").Status`, or with their package's name. Before, the generated code named them by full path, such as `import("/Users/me/project/types").Status`, so `--check` failed on other machines and in CI.

Run gen-gen once to replace the old paths. The new text is also what `FakerOverrides` keys and `typeText` in `FakerStrategy` see for these types.
