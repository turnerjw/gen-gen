---
"@trnr/gen-gen": minor
---

Generate code with a core written in [Blood](https://github.com/anomalyco/blood) and shipped as WebAssembly.

Fix a "Maximum call stack size exceeded" crash on types that contain themselves through arrays, such as `type Json = string | Json[]`.
