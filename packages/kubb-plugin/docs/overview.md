# gen-gen

Generates a [gen-gen](https://github.com/turnerjw/gen-gen) function for every schema and operation in your OpenAPI spec. Each returns valid, typed test data, and takes an object or a callback to change it.

```ts
const user = generateUser(({ generateAddress }) => ({
  role: "admin",
  address: generateAddress({ city: "Oslo" }),
}));
```

## Example

```ts
import { defineConfig } from "kubb/config";
import { pluginTs } from "@kubb/plugin-ts";
import { pluginGenGen } from "@trnr/kubb-plugin-gen-gen";

export default defineConfig({
  input: "./openapi.yaml",
  output: { path: "./src/gen" },
  plugins: [
    pluginTs(),
    pluginGenGen({
      fakerOverrides: {
        "User.email": (faker) => faker.internet.exampleEmail(),
        role: "member",
      },
    }),
  ],
});
```

The [README](https://github.com/turnerjw/gen-gen/tree/main/packages/kubb-plugin#readme) lists all options, how overrides match, and what is generated.
