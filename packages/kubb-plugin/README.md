# @trnr/kubb-plugin-gen-gen

A [Kubb](https://kubb.dev) v5 plugin that generates [gen-gen](https://github.com/turnerjw/gen-gen) test data functions from an OpenAPI spec. It replaces `@kubb/plugin-faker`.

```ts
import { generateUser } from "./gen/mocks";

const user = generateUser();
const admin = generateUser({ role: "admin" });
const inOslo = generateUser(({ generateAddress, generateTagsItems }) => ({
  address: generateAddress({ city: "Oslo" }),
  tags: generateTagsItems(3, { color: "red" }),
}));
```

## Install

```bash
npm install -D kubb @kubb/plugin-ts @trnr/kubb-plugin-gen-gen @faker-js/faker
```

It needs Kubb 5.43 or later, which needs Node.js 22.22 or later. `@kubb/plugin-ts` writes the types that the functions return.

## Configure

```ts
// kubb.config.ts
import { defineConfig } from "kubb/config";
import { pluginTs } from "@kubb/plugin-ts";
import { pluginGenGen } from "@trnr/kubb-plugin-gen-gen";

import type { TypedFakerOverrides } from "./src/gen/mocks/genGenHelpers";

export default defineConfig({
  input: "./openapi.yaml",
  output: { path: "./src/gen" },
  plugins: [
    pluginTs(),
    pluginGenGen({
      output: { path: "mocks", barrel: { type: "named" } },
      fakerOverrides: {
        "User.email": (faker) => faker.internet.exampleEmail(),
        role: "member",
        UserStatusKey: "active",
      } satisfies TypedFakerOverrides,
      fakerStrategy: ({ propertyName, schema }) => {
        if (schema.type === "string" && propertyName?.endsWith("Name")) {
          return (faker) => faker.person.lastName();
        }
      },
      deepMerge: true,
      optionalProperties: "include",
      locale: "en",
      seed: 1,
    }),
  ],
});
```

`TypedFakerOverrides` suggests every path in your spec. Your editor finds it once Kubb has run for the first time.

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

Keys match [as in gen-gen](https://github.com/turnerjw/gen-gen#faker-override-matching): first the path from the type (`"User.address.city"`), then the path without it, the property name, and the type. Case and whitespace don't matter. A key that matches nothing gets a warning that suggests a close one.

- A **function** is copied into the generated files, so it can only use `faker`, as its parameter or as an import in the config. It can't use other variables from the config.
- A **string, number, boolean or `null`** is the value itself.

A referenced schema has its own function, so use its own name in the path: `"Address.city"`, not `"User.address.city"`.

`fakerStrategy` gets what gen-gen's does (`rootTypeText`, `path`, `propertyName`, `typeText` and so on) and also `schema`, Kubb's node with the `format`, limits, `examples` and `x-` extensions. It returns a function, a string with a Faker expression, or nothing.

## What is generated

One file per schema and per operation, and `genGenHelpers.ts` with the code they share.

| In the spec | Functions |
|---|---|
| Schema `User` | `generateUser` |
| Parameters of `getUser` | `generateGetUserPath`, `…Query`, `…Headers`, `…Cookies` |
| Request body | `generateGetUserBody` |
| Responses | `generateGetUserStatus200` for each status, and `generateGetUserResponse` for any success |
| Several content types | one more function for each, such as `generateGetUserBodyJson` |

Functions for objects take an object or a callback. Functions for anything else, such as a list or an enum, take the whole value.

Values fit the schema:

- **Formats, limits, enums and `multipleOf`** choose the Faker call, for example `faker.internet.email()` for `format: email`.
- **Patterns** use `faker.helpers.fromRegExp` if it gets the pattern right. Otherwise the file has a fixed set of strings that match.
- **Examples** are used only for a pattern or format that nothing else can satisfy.
- **`allOf`** is merged. A **`oneOf` with a discriminator** picks the variant that your override names: `generatePet({ kind: "dog" })` returns a dog.
- **Schemas that contain themselves** stop after one level.
- **Nullable** objects and lists always have a value, so that their helpers exist and overrides can be partial: `generateUser({ address: { city: "Oslo" } })`. Other nullable values are sometimes `null`.

It doesn't guarantee `not`, `if`/`then`/`else`, `contains`, `dependentRequired` or `patternProperties`. Use an override for those.

## Coming from `@kubb/plugin-faker`

- `createUser(data)` becomes `generateUser(overrides)`. To keep the old function names, import `casing` from `kubb/kit` and pass `resolver: { name: (name) => casing.camel(name, { prefix: "create" }) }`. Kubb passes names such as `getUser Status 200`, which aren't valid in code without it.
- Use `fakerOverrides` or `fakerStrategy` instead of `printer`, `dateParser` and `regexGenerator`.
- `@kubb/plugin-msw` with `parser: "faker"` looks for `@kubb/plugin-faker` by name, so it can't use these functions. Pass them to its handlers yourself.
