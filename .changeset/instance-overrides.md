---
"@trnr/gen-gen": minor
---

Keep class instances in overrides. With `deepMerge: true`, the default, an instance that overrode a generated object was merged like a plain object: `new Money()` lost its methods, and a `Map`, a `URL` or `new Error("boom")` was ignored. Now only plain objects merge, and anything else arrives as the object you passed:

```ts
const price = new Money(5, "NOK");
generateOrder({ price }).price === price; // true
```

- A nested instance has to have all of its fields. Before, the merge filled in the ones it lacked.
- Where an expression in `FakerOverrides` makes an instance, such as `() => new Money()`, a partial object now replaces it, and there is no nested helper such as `generatePrice` for it. Both used to turn it into a plain object, and helpers did so with `deepMerge: false` too. The types no longer offer helpers for `Map` and `Set` properties.
- An instance as the whole override, as in `generateUser(new User())`, still gives its fields to a new plain object.

**Run gen-gen once after upgrading to 0.3.0.** The helper code in every generated file has changed, so `gen-gen --check` fails until you do.
