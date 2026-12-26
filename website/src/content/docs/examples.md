---
title: Examples
summary: Short, self-contained recipes for common gen-gen scenarios.
keywords: [examples, recipes, patterns, testing]
---

Each example below is self-contained. Copy the type definition, add it to your `data-gen.ts` imports, and run gen-gen.

## Testing error states

Pin a nullable or union field to the error case:

```ts
// types.ts
export type ApiResponse = {
  data: string | null;
  error: string | null;
  status: "success" | "error" | "pending";
};

// test
const errorResponse = generateApiResponse({
  data: null,
  error: "Something went wrong",
  status: "error",
});
expect(renderError(errorResponse)).toContain("Something went wrong");
```

## Nested objects with deep merge

Override a deeply nested field and keep its siblings:

```ts
// types.ts
export type UserFixture = {
  profile: {
    name: string;
    settings: {
      theme: string;
      locale: string;
    };
  };
};

// test -- only override theme, locale stays random
const user = generateUserFixture(({ generateProfile }) => ({
  profile: generateProfile(({ generateSettings }) => ({
    settings: generateSettings({ theme: "dark" }),
  })),
}));
expect(user.profile.settings.theme).toBe("dark");
expect(user.profile.name).toBeTruthy(); // still populated
```

## Discriminated unions

gen-gen picks a random variant. Override to test a specific one:

```ts
// types.ts
export type EventPayload =
  | { kind: "user"; userId: string; admin: boolean }
  | { kind: "order"; orderId: number; total: number };

export type Event = {
  id: string;
  payload: EventPayload;
};

// test -- force the user variant
const event = generateEvent({
  payload: { kind: "user", userId: "u-123", admin: true },
});
```

If gen-gen picked the order variant, `event.payload` also keeps its `orderId` and `total`. Compare the fields you set, not the whole object.

## Callback helpers for nested objects

Use the callback form to access typed helper functions:

```ts
// types.ts
export type CheckoutDraft = {
  orderId: string;
  profile: { fullName: string; email: string; marketingOptIn: boolean };
  shipping: {
    address: { line1: string; city: string; countryCode: string; postalCode: string };
    instructions: string;
  };
  tags: string[];
};

// test
const draft = generateCheckoutDraft(({ generateShipping }) => ({
  shipping: generateShipping(({ generateAddress }) => ({
    address: generateAddress({ city: "Portland", countryCode: "US" }),
    instructions: "Leave at door",
  })),
}));
```

## Custom faker expressions

Use `FakerOverrides` to produce semantically meaningful data:

```ts
// data-gen.ts
import { faker } from "@faker-js/faker";
import type { User } from "./types";

const FakerOverrides = {
  "User.id": () => faker.string.uuid(),
  email: () => faker.internet.email(),
  "User.createdAt": () => faker.date.recent().toISOString(),
} as const;

/**
 * Generated below - DO NOT EDIT
 */
```

Now `generateUser()` produces realistic UUIDs, email addresses, and ISO date strings instead of generic random words.

## Faker strategy for project-wide conventions

When many types share the same conventions, use a `FakerStrategy` instead of repeating overrides:

```ts
// data-gen.ts
type Strategy = (
  ctx: import("@trnr/gen-gen").FakerStrategyContext,
) => import("@trnr/gen-gen").FakerStrategyResult | undefined;

const FakerStrategy: Strategy = (ctx) => {
  if (ctx.propertyName === "email") {
    return () => faker.internet.email();
  }
  if (ctx.propertyName === "id" && ctx.typeText === "string") {
    return () => faker.string.uuid();
  }
  return undefined;
};
```

This applies to every `email` and string `id` property across all generated types in that file. Keep types out of the function itself, or gen-gen [skips it](/docs/configuration#faker-strategies).

## Enums

Import the enum next to your types, without `type`, so that the generated code can use its short name:

```ts
// types.ts
export enum Status {
  Draft = "draft",
  Active = "active",
  Closed = "closed",
}

export type Ticket = {
  status: Status;
  title: string;
};

// data-gen.ts
import { Status } from "./types";
import type { Ticket } from "./types";

// Generated: status: faker.helpers.arrayElement(["draft", "active", "closed"]) as Status

// test -- pin to a specific value
const ticket = generateTicket({ status: Status.Active });
```

## Branded types

Branded primitives are cast to their type. Import those types too, without `type`:

```ts
// types.ts
export type UserId = string & { readonly __brand: "UserId" };
export type AmountCents = number & { readonly __brand: "AmountCents" };

export type Invoice = {
  id: UserId;
  total: AmountCents;
  note?: string;
};

// data-gen.ts
import { AmountCents, UserId } from "./types";
import type { Invoice } from "./types";

// Generated: id: faker.word.noun() as UserId
// Generated: total: faker.number.int({ min: 1, max: 1000 }) as AmountCents
```

If you leave the import out, the generated code [writes `import("./types").UserId`](/docs/troubleshooting#generated-code-contains-importtype).

## Skipping properties with @gen-gen-ignore

Exclude internal or complex properties from generation:

```ts
// types.ts
export type Account = {
  id: string;
  /** @gen-gen-ignore */
  profile: { locale: string; timezone: string };
  email: string;
};

// Generated: profile: {} as { locale: string; timezone: string; }

// test -- override when you need it
const account = generateAccount({
  profile: { locale: "en-US", timezone: "America/New_York" },
});
```
