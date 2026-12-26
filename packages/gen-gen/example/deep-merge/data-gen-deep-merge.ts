import type {UserFixture} from "./deep-merge-types";
import {faker} from "@faker-js/faker";

/**
 * Add concrete generics here to generate functions for them
 */
type ConcreteGenerics = [];

/**
 * Generated below - DO NOT EDIT
 */

export type FakerOverridePaths =
  | "UserFixture.profile"
  | "UserFixture.profile.name"
  | "UserFixture.profile.settings"
  | "UserFixture.profile.settings.locale"
  | "UserFixture.profile.settings.theme"
;

export type TypedFakerOverrides = {
  [K in FakerOverridePaths | (string & {})]?: ((...args: any[]) => unknown) | string;
};

type __GenGenPlainObject<T> = T extends object
  ? T extends readonly unknown[]
    ? never
    : T extends (...args: any[]) => any
      ? never
      : T extends Date | ReadonlyMap<any, any> | ReadonlySet<any>
        ? never
        : T
  : never;

type __GenGenArrayItemPlainObject<T> = T extends readonly (infer U)[]
  ? __GenGenPlainObject<NonNullable<U>>
  : never;

type GenGenHelpers<T extends object> = {
  [K in keyof T as __GenGenPlainObject<NonNullable<T[K]>> extends never
    ? never
    : `generate${Capitalize<string & K>}`]: (
      overrides?: GenGenOverrides<__GenGenPlainObject<NonNullable<T[K]>>>,
    ) => __GenGenPlainObject<NonNullable<T[K]>>;
} & {
  [K in keyof T as __GenGenArrayItemPlainObject<NonNullable<T[K]>> extends never
    ? never
    : `generate${Capitalize<string & K>}Item`]: (
      overrides?: GenGenOverrides<__GenGenArrayItemPlainObject<NonNullable<T[K]>>>,
    ) => __GenGenArrayItemPlainObject<NonNullable<T[K]>>;
} & {
  [K in keyof T as __GenGenArrayItemPlainObject<NonNullable<T[K]>> extends never
    ? never
    : `generate${Capitalize<string & K>}Items`]: (
      count: number,
      overrides?: GenGenOverrides<__GenGenArrayItemPlainObject<NonNullable<T[K]>>>,
    ) => __GenGenArrayItemPlainObject<NonNullable<T[K]>>[];
};

type __GenGenInstanceKey =
  | (typeof Symbol)["hasInstance" | "iterator" | "match" | "toStringTag"]
  | "addEventListener"
  | "arrayBuffer"
  | "toJSON";

type __GenGenMergeable<T> = T extends __GenGenPlainObject<T>
  ? [keyof T] extends [never]
    ? never
    : [Extract<keyof T, __GenGenInstanceKey>] extends [never]
      ? Readonly<T> extends T
        ? Required<T> extends Required<Error>
          ? never
          : T
        : never
      : never
  : never;

type __GenGenIndex<T> = { [K in keyof T as {} extends Record<K, 1> ? K : never]: T[K] };

type __GenGenKeys<T> = T extends unknown ? keyof T : never;

type __GenGenVariants<T, U = T> = T extends unknown ? ([U] extends [T] ? never : U) : never;

type __GenGenEvery<T, K extends PropertyKey> = (
  T extends unknown ? (value: K extends keyof T ? T[K] : never) => void : never
) extends (value: infer V) => void
  ? V
  : never;

type __GenGenPartialOf<T> = [T] extends [__GenGenMergeable<T>] ? __GenGenMerge<T> : never;

type __GenGenFields<T> = { [K in keyof T]?: T[K] | __GenGenPartialOf<T[K]> };

type __GenGenShared<T> = {
  [K in __GenGenKeys<T>]?: [never] | __GenGenEvery<T, K> | (K extends keyof T ? __GenGenPartialOf<T[K]> : never);
};

type __GenGenMerge<T> = [__GenGenVariants<T>] extends [never]
  ? [keyof __GenGenIndex<T>] extends [never]
    ? __GenGenFields<T>
    : __GenGenFields<T> & __GenGenIndex<T>
  : [__GenGenKeys<__GenGenIndex<T>>] extends [never]
    ? __GenGenShared<T>
    : never;

/** What a deep merge can complete: objects may be partial at any depth, and any other value is whole. */
type GenGenDeepPartial<T extends object> = Partial<T> | __GenGenMerge<T>;

type GenGenOverrides<T extends object> = GenGenDeepPartial<T> | ((helpers: GenGenHelpers<T>) => GenGenDeepPartial<T>);

function __genGenIsMergeable(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  // Only plain objects merge. `Object.prototype`, in any realm, is the prototype that has none itself.
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || (Object.getPrototypeOf(prototype) === null && !(Symbol.toStringTag in value));
}

function __genGenMergeDeep<T>(base: T, overrides: Partial<T> | undefined): T {
  if (!overrides) {
    return base;
  }

  if (!__genGenIsMergeable(base) || typeof overrides !== "object" || Array.isArray(overrides) || overrides instanceof Date) {
    return overrides as T;
  }

  const result: Record<string, unknown> = { ...base };
  for (const [key, overrideValue] of Object.entries(overrides)) {
    const baseValue = result[key];
    if (__genGenIsMergeable(baseValue) && __genGenIsMergeable(overrideValue)) {
      result[key] = __genGenMergeDeep(baseValue, overrideValue);
      continue;
    }

    result[key] = overrideValue;
  }

  return result as T;
}

function __genGenCreateHelper<T extends object>(
  base: T,
  helperCache: WeakMap<object, unknown> = new WeakMap(),
): (overrides?: GenGenOverrides<T>) => T {
  const cached = helperCache.get(base as object);
  if (cached) {
    return cached as (overrides?: GenGenOverrides<T>) => T;
  }

  const generate = (overrides?: GenGenOverrides<T>): T => {
    const helpers = {} as GenGenHelpers<T>;
    for (const [key, value] of Object.entries(base as Record<string, unknown>)) {
      if (!__genGenIsMergeable(value)) {
        if (Array.isArray(value)) {
          const firstMergeableItem = value.find(__genGenIsMergeable);
          if (firstMergeableItem) {
            const arrayItemHelperName = `generate${key[0]?.toUpperCase() ?? ""}${key.slice(1)}Item`;
            (helpers as Record<string, unknown>)[arrayItemHelperName] = __genGenCreateHelper(firstMergeableItem, helperCache);
            const arrayItemsHelperName = `generate${key[0]?.toUpperCase() ?? ""}${key.slice(1)}Items`;
            (helpers as Record<string, unknown>)[arrayItemsHelperName] = (count: number, overrides?: GenGenOverrides<typeof firstMergeableItem>) =>
              Array.from({ length: count }, () => (__genGenCreateHelper(firstMergeableItem, helperCache))(overrides));
          }
        }

        continue;
      }

      const helperName = `generate${key[0]?.toUpperCase() ?? ""}${key.slice(1)}`;
      (helpers as Record<string, unknown>)[helperName] = __genGenCreateHelper(value, helperCache);
    }

    const resolvedOverrides: Partial<T> | undefined =
      typeof overrides === "function"
        ? (overrides as (nestedHelpers: GenGenHelpers<T>) => Partial<T>)(helpers)
        : (overrides as Partial<T> | undefined);

    return __genGenMergeDeep(base, resolvedOverrides);
  };

  helperCache.set(base as object, generate);
  return generate;
}

export type GenerateUserFixtureCallbackParam = (helpers: GenGenHelpers<UserFixture>) => GenGenDeepPartial<UserFixture>;

export function generateUserFixture(overrides?: GenGenDeepPartial<UserFixture> | GenerateUserFixtureCallbackParam): UserFixture {
  const base: UserFixture = {
    profile: {
      name: faker.word.noun(),
      settings: {
        theme: faker.word.noun(),
        locale: faker.word.noun(),
      },
    },
  };
  const generate = __genGenCreateHelper(base);
  return generate(overrides);
}
