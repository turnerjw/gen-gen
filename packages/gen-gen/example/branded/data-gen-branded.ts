import type {Invoice} from "./branded-types";
import {faker} from "@faker-js/faker";

/**
 * Add concrete generics here to generate functions for them
 */
type ConcreteGenerics = [];

/**
 * Generated below - DO NOT EDIT
 */

export type FakerOverridePaths =
  | "Invoice.id"
  | "Invoice.note"
  | "Invoice.total"
;

export type TypedFakerOverrides = {
  [K in FakerOverridePaths | (string & {})]?: ((...args: any[]) => unknown) | string;
};

type __GenGenPlainObject<T> = T extends object
  ? T extends readonly unknown[]
    ? never
    : T extends (...args: any[]) => any
      ? never
      : T extends Date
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

type GenGenOverrides<T extends object> = Partial<T> | ((helpers: GenGenHelpers<T>) => Partial<T>);

function __genGenIsMergeable(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}

function __genGenMergeDeep<T>(base: T, overrides: Partial<T> | undefined): T {
  if (!overrides) {
    return base;
  }

  if (!__genGenIsMergeable(base) || !__genGenIsMergeable(overrides)) {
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
        : overrides;

    return __genGenMergeDeep(base, resolvedOverrides);
  };

  helperCache.set(base as object, generate);
  return generate;
}

export type GenerateInvoiceCallbackParam = (helpers: GenGenHelpers<Invoice>) => Partial<Invoice>;

export function generateInvoice(overrides?: Partial<Invoice> | GenerateInvoiceCallbackParam): Invoice {
  const base: Invoice = {
    id: faker.word.noun() as import("./branded-types").UserId,
    total: faker.number.int({ min: 1, max: 1000 }) as import("./branded-types").AmountCents,
    note: faker.datatype.boolean() ? faker.word.noun() : undefined,
  };
  const generate = __genGenCreateHelper(base);
  return generate(overrides);
}
