---
"@trnr/gen-gen": major
---

Remove typeMappingPresets; use FakerStrategy in your data-gen file instead.

BREAKING: FakerStrategy now returns faker functions (e.g., `() => faker.string.uuid()`) instead of `{ expression, invokeMode }` objects.
