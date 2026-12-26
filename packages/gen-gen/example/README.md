# Examples

- `basic/`: base nested helper callback usage (`data-gen.ts`, `types.ts`, `usage.ts`, `usage-nested.ts`).
- `generics/`: concrete generics via `ConcreteGenerics`.
- `unions/`: literal unions and discriminated object unions.
- `deep-merge/`: overriding nested fields, directly and with nested helpers.
- `filters/`: include/exclude generator filtering.
- `custom-faker/`: custom faker override expressions.
- `ignore/`: `@gen-gen-ignore` for type/property control.
- `policy/`: optional, readonly and index-signature properties. Add a `GenGenConfig` to the file to change how they're handled.
- `branded/`: branded/opaque primitive alias generation.
- `enums/`: enum-aware value generation from enum members.

The options are in each `data-gen` file, above the marker. Generate the files from `packages/gen-gen`, after `bun run build`:

```bash
bun ./dist/cli.js --input example/basic/data-gen.ts
bun ./dist/cli.js --input example/generics/data-gen-generics.ts
bun ./dist/cli.js --input example/unions/data-gen-unions.ts
bun ./dist/cli.js --input example/deep-merge/data-gen-deep-merge.ts
bun ./dist/cli.js --input example/filters/data-gen-filters.ts
bun ./dist/cli.js --input example/custom-faker/data-gen-custom-faker.ts
bun ./dist/cli.js --input example/ignore/data-gen-ignore.ts
bun ./dist/cli.js --input example/policy/data-gen-policy.ts
bun ./dist/cli.js --input example/branded/data-gen-branded.ts
bun ./dist/cli.js --input example/enums/data-gen-enums.ts
```
