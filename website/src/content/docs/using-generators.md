---
title: Using Your Generators
summary: How to call generated functions, pass overrides, use nested helpers, and handle special cases.
keywords: [overrides, helpers, callbacks, unions]
---

Every object type that your `data-gen.ts` file imports with `import type` gets a `generateX` function. This page covers how to call those functions and customize their output.

## Basic usage

Call the generator with no arguments for a fully random object:

```ts
import { generateUser } from "./data-gen";

const user = generateUser();
// { id: "statue", name: "tennis", email: "fedora", role: "admin" }
```

Every call returns fresh random data. Strings are random nouns until you say otherwise with [Faker overrides](/docs/configuration#faker-overrides).

## Partial overrides

Pass a partial object to pin specific fields. Everything else stays random.

```ts
const admin = generateUser({ role: "admin" });
// role is always "admin", everything else is random
```

Overrides are type-safe: TypeScript reports a field that doesn't exist on the type, at any depth.

## Deep merge (default)

When your type has nested objects, overrides are deep-merged by default. You only need to specify the nested fields you care about.

```ts
// Given: type UserProfile = { profile: { name: string; settings: { theme: string; locale: string } } }
const user = generateUserProfile({
  profile: { settings: { theme: "dark" } },
});
// profile.settings.theme is "dark"
// profile.settings.locale is still random
// profile.name is still random
```

TypeScript accepts a partial object wherever the merge can always fill in the rest. Other values have to be whole:

- **Arrays, functions and instances**, such as a date, a `Map`, a `URL` or an object of your own class, replace the generated value and stay the same object.
- **Objects that can be `null`, `undefined` or something else** may have no generated object to merge into. Pass a whole one, such as `{ address: generateAddress({ city: "Oslo" }) }`.
- **Unions of objects** may have generated another variant. Fields that every variant has can be set alone. For anything else, pass a whole variant.

Only plain objects merge. Give a nested instance all of its fields, because nothing fills in the rest and TypeScript can't always tell it from a partial object. Where an expression in `FakerOverrides` makes an instance, such as `() => new Money()`, a partial object replaces it, and there is no nested helper for it.

An instance as the whole override, as in `generateUser(new User())`, gives its own fields to a new plain object. gen-gen fills in the ones it doesn't have.

Without deep merge, passing `{ profile: { settings: { theme: "dark" } } }` would wipe out `locale` and `name`. Deep merge is enabled by default and can be disabled with `GenGenConfig` (see [Configuration](/docs/configuration)).

## Callback overrides with nested helpers

For more control over nested objects, pass a callback instead of a plain object. The callback receives a typed helper for each property that holds an object. Each helper takes overrides or a callback of its own, so you can go as deep as the type does.

```ts
const draft = generateCheckoutDraft(({ generateShipping }) => ({
  shipping: generateShipping(({ generateAddress }) => ({
    address: generateAddress({ city: "Portland" }),
    instructions: "Leave at door",
  })),
}));
// shipping.address.city is "Portland"
// shipping.address.line1, countryCode, postalCode are random
```

Helpers are named after the property: `generate{PropertyName}`. For array items with object elements, you also get `generate{PropertyName}Item` and `generate{PropertyName}Items`:

```ts
const draft = generateCheckoutDraft((helpers) => ({
  items: [
    helpers.generateItemsItem({ quantity: 3 }),
    helpers.generateItemsItem({ quantity: 1 }),
  ],
}));
```

The `generate{PropertyName}Items` helper makes several items at once:

```ts
const draft = generateCheckoutDraft((helpers) => ({
  items: helpers.generateItemsItems(5),
}));
// items has exactly 5 items
```

Within one call, these helpers start from the same random item, so items differ only where you override them. For a tuple, that is its first object.

## Union types

gen-gen handles union types automatically:

- **String literal unions** (`"idle" | "loading" | "error"`) use `faker.helpers.arrayElement(...)` to pick a random member.
- **Numeric literal unions** (`1 | 2 | 3`) work the same way.
- **Discriminated unions** (`{ kind: "user"; ... } | { kind: "order"; ... }`) pick a random variant.
- **Nullable types** (`string | null`) randomly choose between the value and `null`. A union with more members, such as `"a" | "b" | null`, is never `null`.
- **Optional types** (`string | undefined`) randomly choose between the value and `undefined`.

To pin a value in a test, override the field:

```ts
const example = generateUnionExample({ status: "error" });
```

When the field is an object union, deep merge adds your override to whichever variant was picked, and that variant's own fields stay. If a test compares the whole object, build that field by hand and add it to the result: `{ ...generateEvent(), payload }`.

## Tuples, Maps and Sets

A tuple has one value for each element, in order. A `Map` or `Set` is a real one with one to three entries, or fewer if some of them are equal:

```ts
// Given: interface Stock { size: [width: number, unit: string]; counts: Map<string, number>; tags: ReadonlySet<string> }
const stock = generateStock();
// stock.size is like [412, "harbor"]
// stock.counts.get(key) works
// stock.tags has one to three words
```

Optional elements, as in `[string, number?]`, and rest elements, as in `[string, ...number[]]`, have one value too. With `optionalProperties: "omit"`, optional elements are left out.

What is inside has the path of the property, as in arrays. For `users: Map<string, User>` in `Team`, the key `Team.users.email` in `FakerOverrides` sets the email of each user. A type's name as the key, such as `UserId`, also reaches elements, keys and values.

Like arrays, dates, Maps and Sets have no generator of their own. Import the type that holds them.

gen-gen doesn't make other instances. It writes `{} as T` for types with a member such as `[Symbol.iterator]`, and for built-in ones that hold such a type: `Promise`, `RegExp`, `Uint8Array` and `URL`, for example. Set them in `FakerOverrides`:

```ts
const FakerOverrides = {
  URL: () => new URL(faker.internet.url()),
};
```

Members that your own types name by a symbol, such as a `[brand]`, and `#private` ones are left out, and the object is cast to its type.

## Types that contain themselves

A type can contain itself, directly or through other types. Its values have one level of children and then stop:

```ts
// Given: interface Category { name: string; parent: Category | null; children: Category[] }
const category = generateCategory();
// category.children has one to three categories
// category.children[0].children is []
// category.children[0].parent is null
```

At the last level, lists, Maps and Sets are empty, optional tuple elements are left out, and values that can be `null` or `undefined` are. A union picks a member that doesn't lead back to the same type. This includes unions such as `Text | Link | null`, which are never `null` elsewhere.

For more levels, build them with overrides:

```ts
const category = generateCategory({
  children: [generateCategory({ name: "Shoes" })],
});
// category.children[0].children has categories too
```

An interface that always needs another one of itself, such as `interface Loop { next: Loop }`, has no finite value. gen-gen writes `{} as Loop` at the last level.

An override is your own code, so gen-gen can't stop one that calls the generator it belongs to.
