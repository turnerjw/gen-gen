---
"@trnr/gen-gen": patch
---

Fix watch mode in the CLI and the Vite plugin:

- Edits to type files regenerate the output. Before, both kept using the types they read first.
- Files saved by replacing them, deleted and created again, or created after an import already named them are noticed. So are `.d.ts` files.
- If the first run fails, `gen-gen --watch` and the Vite dev server report the error and wait for a fix. Builds still fail.
- The Vite plugin no longer runs the generator twice at once.

Fix arrays of types gen-gen can't fill in, such as `Record<string, number>[]`. They generated `() => {} as T`, which doesn't parse.
