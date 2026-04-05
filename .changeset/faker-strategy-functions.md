---
"@trnr/gen-gen": minor
---

FakerStrategy now returns faker functions (e.g., `() => faker.string.uuid()`) instead of `{ expression, invokeMode }` objects, matching the FakerOverrides API.
