---
title: Kubb Plugin
summary: Generate typed test data functions from an OpenAPI spec with @trnr/kubb-plugin-gen-gen.
keywords: [kubb, openapi, swagger, plugin, kubb-plugin-faker, msw, schema]
---

If your types come from an OpenAPI spec, `@trnr/kubb-plugin-gen-gen` writes a gen-gen function for every schema and operation in it. It's a plugin for [Kubb](https://kubb.dev) 5 and replaces `@kubb/plugin-faker`.

```ts
import { generateUser } from "./gen/mocks";

const user = generateUser();
const admin = generateUser({ role: "admin" });
const inOslo = generateUser(({ generateAddress, generateTagsItems }) => ({
  address: generateAddress({ city: "Oslo" }),
  tags: generateTagsItems(3, { color: "red" }),
}));
```

The functions take the same overrides and callbacks as the ones gen-gen writes from TypeScript types. See [Using Your Generators](/docs/using-generators).

## Install

```bash
npm install -D kubb @kubb/plugin-ts @trnr/kubb-plugin-gen-gen @faker-js/faker
```

It needs Kubb 5.43 or later, which needs Node.js 22.22 or later. `@kubb/plugin-ts` writes the types that the functions return.

## Configure

Add both plugins to your Kubb config:

```ts
// kubb.config.ts
import { defineConfig } from "kubb/config";
import { pluginTs } from "@kubb/plugin-ts";
import { pluginGenGen } from "@trnr/kubb-plugin-gen-gen";

export default defineConfig({
  input: "./openapi.yaml",
  output: { path: "./src/gen" },
  plugins: [pluginTs(), pluginGenGen()],
});
```

Then run Kubb. The functions go to `src/gen/mocks`:

```bash
npx kubb generate
```

### Options

| Option | Default | Description |
|---|---|---|
| `output`, `group`, `include`, `exclude`, `resolver`, `macros` | `output.path` is `"mocks"` | [Kubb's shared plugin options](https://kubb.dev/docs/5.x) |
| `fakerOverrides` | `{}` | Values by path, property name or type |
| `fakerStrategy` | none | A function that picks a value where no override matches |
| `deepMerge` | `true` | Merge overrides into nested objects instead of replacing them |
| `optionalProperties` | `"include"` | `"omit"` leaves optional properties out |
| `locale` | Faker's default | The language of the data, such as `"de"` |
| `seed` | none | Give the same data on every run |

## Overrides

```ts
import type { TypedFakerOverrides } from "./src/gen/mocks/genGenHelpers";

pluginGenGen({
  fakerOverrides: {
    "User.email": (faker) => faker.internet.exampleEmail(),
    role: "member",
    UserStatusKey: "active",
  } satisfies TypedFakerOverrides,
});
```

`TypedFakerOverrides` completes every path in your spec. It exists once Kubb has run for the first time, so add it after that.

Keys match in the same order [as in gen-gen](/docs/configuration#key-matching): the path from the type, the path without it, the property name, then the type. A key that matches nothing gets a warning that suggests a close one.

- **A function** is copied into the generated files, so it can only use `faker`. It can't use other variables from the config.
- **A string, number, boolean or `null`** is the value itself.

Two kinds of key are easy to get wrong:

- **Referenced schemas** have a function of their own, so start the path with their name: `"Address.city"`, not `"User.address.city"`.
- **Enums** go by the name of their TypeScript type, to which Kubb adds `Key`: `UserStatusKey` for a schema named `UserStatus`.

### Faker strategy

`fakerStrategy` chooses a value where no override matches:

```ts
pluginGenGen({
  fakerStrategy: ({ propertyName, schema }) => {
    if (schema.type === "string" && propertyName?.endsWith("Name")) {
      return (faker) => faker.person.lastName();
    }
  },
});
```

It gets the same fields as [gen-gen's strategy](/docs/configuration#fakerstrategycontext), and `schema`, which has the format, limits, examples and `x-` extensions from your spec. It returns a function, a string with a Faker expression, or nothing. Unlike in a `data-gen.ts` file, it can have types inside and use anything in your config. Only the function it returns is limited to `faker`.

## What is generated

Kubb writes one file per schema and one per operation, and `genGenHelpers.ts` with the code they share.

| In the spec | Functions |
|---|---|
| Schema `User` | `generateUser` |
| Parameters of `getUser` | `generateGetUserPath`, `generateGetUserQuery`, `generateGetUserHeaders`, `generateGetUserCookies` |
| Request body of `updateUser` | `generateUpdateUserBody` |
| Responses of `getUser` | `generateGetUserStatus200` and so on for each status, and `generateGetUserResponse` for any success |
| Several content types | One more function for each, such as `generateUpdateUserBodyJson` |

Functions for objects take an object or a callback. Functions for anything else, such as a list or an enum, take the whole value: `generateUserStatus("blocked")`.

Values fit the schema:

- **Formats, limits, enums and `multipleOf`** choose the Faker call, for example `faker.internet.email()` for `format: email`.
- **Patterns** use `faker.helpers.fromRegExp` if it gets the pattern right. Otherwise the file has a fixed set of strings that match.
- **Examples** are used only for a pattern or format that nothing else can satisfy.
- **`allOf`** is merged. **`oneOf` with a discriminator** picks the variant that your override names: `generatePet({ kind: "dog" })` returns a dog.
- **Schemas that contain themselves** stop after one level.
- **Nullable** objects and lists always have a value, so that their helpers exist and overrides can be partial: `generateUser({ address: { city: "Oslo" } })`. Other nullable values are sometimes `null`.

The plugin doesn't guarantee `not`, `if`/`then`/`else`, `contains`, `dependentRequired` or `patternProperties`. Use an override for those.

## Moving from @kubb/plugin-faker

1. Replace `pluginFaker()` with `pluginGenGen()` in your Kubb config. `locale` and `seed` keep their names.
2. Replace `printer`, `dateParser` and `regexGenerator` with `fakerOverrides` or `fakerStrategy`.
3. Change `createUser(data)` to `generateUser(overrides)` in your tests, or keep the old names as shown below.
4. If you use `@kubb/plugin-msw` with `parser: "faker"`, change that too. It only works with `@kubb/plugin-faker`, so pass the generated data to its handlers yourself.

To keep names like `createUser`, name the functions with Kubb's own helper:

```ts
import { casing } from "kubb/kit";

pluginGenGen({
  resolver: { name: (name) => casing.camel(name, { prefix: "create" }) },
});
```

`casing.camel` matters: Kubb passes names such as `getUser Status 200`, which aren't valid in code. The files are still called `generateUser.ts`.
