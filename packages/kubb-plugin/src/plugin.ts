import {createRequire} from "node:module";

import {pluginTsName, type ResolverTs} from "@kubb/plugin-ts";
import {
  Resolver,
  addMacro,
  addTemplate,
  casing,
  createResolver,
  defineExtension,
  resolverCasedFile,
  resolverOperationParams,
  resolverOperationResponse,
  setResolver,
  type Exclude,
  type Include,
  type OutputOptions,
  type PluginType,
  type ResolvedPluginOptions,
  type ResolverInput,
  type ast,
} from "kubb/kit";

import type {FakerOverride} from "./rules.js";
import type {FakerStrategy} from "./schema-reader.js";
import {operationTemplate, outputTemplate, schemaTemplate} from "./templates.js";

export const pluginGenGenName = "plugin-gen-gen";

export type FakerOverrides = Record<string, FakerOverride>;

/** Names the generated functions and files. */
export type ResolverGenGen = Resolver & {
  param: ResolverTs["param"];
  response: Omit<ResolverTs["response"], "options">;
};

export type PluginGenGenOptions = OutputOptions & {
  /** Schemas and operations to generate. */
  include?: Include[];
  /** Schemas and operations to leave out. Values that refer to one are written in place. */
  exclude?: Exclude[];
  /** Changes how functions and files are named. */
  resolver?: ResolverInput<ResolverGenGen>;
  /** Changes schemas before this plugin reads them. */
  macros?: ast.Macro[];
  /**
   * Values by path (`"User.email"`), property name (`"email"`) or type (`"UserStatusKey"`), as in
   * gen-gen. Functions are copied into the generated files, so they can only use `faker`.
   */
  fakerOverrides?: FakerOverrides;
  /** Chooses a Faker expression for each value that no override matches. */
  fakerStrategy?: FakerStrategy;
  /**
   * Whether overrides of nested objects are merged into them instead of replacing them.
   *
   * @default true
   */
  deepMerge?: boolean;
  /**
   * Whether generated objects have their optional properties.
   *
   * @default 'include'
   */
  optionalProperties?: "include" | "omit";
  /** The locale of the generated data, such as `'de'` or `'pt_BR'`. */
  locale?: string;
  /** Seeds Faker, so that every run of the generated code gives the same data. */
  seed?: number | number[];
};

export type PluginGenGenResolvedOptions = ResolvedPluginOptions<PluginGenGenOptions> &
  Pick<PluginGenGenOptions, "fakerStrategy" | "locale" | "seed"> &
  Required<Pick<PluginGenGenOptions, "fakerOverrides" | "deepMerge" | "optionalProperties">>;

export type PluginGenGen = PluginType<
  typeof pluginGenGenName,
  PluginGenGenOptions,
  PluginGenGenResolvedOptions,
  ResolverGenGen
>;

declare global {
  namespace Kubb {
    interface PluginRegistry {
      "plugin-gen-gen": PluginGenGen;
    }
  }
}

const {version} = createRequire(import.meta.url)("../package.json") as {version: string};

const functionName = (name: string): string => casing.camel(name, {prefix: "generate"});

export const resolverGenGen = createResolver<PluginGenGen>({
  pluginName: pluginGenGenName,
  name: functionName,
  ...resolverCasedFile(functionName),
  ...resolverOperationParams,
  ...resolverOperationResponse,
});

/**
 * Generates a gen-gen function for every schema and operation in an OpenAPI spec, typed by
 * `@kubb/plugin-ts`.
 *
 * @example
 * pluginGenGen({ fakerOverrides: { "User.email": (faker) => faker.internet.exampleEmail() } })
 */
export const pluginGenGen = defineExtension<PluginGenGen>({
  kind: "plugin",
  // Kubb runs again after an upgrade only if the version tells it about one.
  meta: {name: pluginGenGenName, version},
  dependencies: {[pluginTsName]: {}},
  setup(options) {
    setResolver(options.resolver ? Resolver.merge(resolverGenGen, ...[options.resolver].flat()) : resolverGenGen);
    addMacro(...(options.macros ?? []));
    addTemplate(schemaTemplate);
    addTemplate(operationTemplate);
    addTemplate(outputTemplate);
    return {
      output: options.output ?? {path: "mocks", barrel: {type: "named"}},
      group: options.group ?? null,
      include: options.include,
      exclude: options.exclude ?? [],
      override: [],
      fakerOverrides: options.fakerOverrides ?? {},
      fakerStrategy: options.fakerStrategy,
      deepMerge: options.deepMerge ?? true,
      optionalProperties: options.optionalProperties ?? "include",
      locale: options.locale,
      seed: options.seed,
    };
  },
});
