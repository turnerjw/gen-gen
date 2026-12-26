---
"@trnr/gen-gen": minor
---

Fix functions that never returned for types that contain themselves, such as `interface Node { children: Node[] }`. They now stop after one level of children: a list ends empty, a nullable or optional value ends as `null` or `undefined`, and a union ends in a member that doesn't lead back. Such types without a function of their own end the same way, where they used to become `{} as T`.
