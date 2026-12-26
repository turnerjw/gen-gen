---
"@trnr/gen-gen": minor
---

Type deep overrides the way they merge. With `deepMerge: true`, the default, nested objects can be partial at any depth:

```ts
generateUser({ profile: { settings: { theme: "dark" } } });
```

This worked before, but TypeScript reported the missing fields. Values that the merge can't complete still have to be whole: arrays, dates, functions, instances such as a `Map`, objects that can be `null` or `undefined`, and a union's variants. Types stay as they were with `deepMerge: false`.

Regenerate your `data-gen.ts` to get the new types.
