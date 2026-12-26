import fs from "node:fs";
import path from "node:path";

import {faker} from "@faker-js/faker";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {expect, test} from "bun:test";
import {casing} from "kubb/kit";

import {resolverGenGen} from "../src/index.js";
import {generate, typeErrors} from "./kubb.js";

type Json = {[key: string]: any};

const RUNS = Number(process.env.RUNS ?? 100);

/** The schema that each generated function's values have to match, by function name. */
function expectations(spec: Json): Map<string, Json> {
  const expected = new Map<string, Json>();
  for (const name of Object.keys(spec.components.schemas)) {
    expected.set(resolverGenGen.name(name), {$ref: `#/components/schemas/${name}`});
  }
  // Kubb makes a schema of a shared request body that has one of its own.
  for (const [name, body] of Object.entries<Json>(spec.components.requestBodies ?? {})) {
    const {schema} = body.content["application/json"];
    if (!schema.$ref) {
      expected.set(resolverGenGen.name(name), schema);
    }
  }
  for (const item of Object.values<Json>(spec.paths)) {
    for (const method of ["get", "put", "post", "delete"]) {
      const operation = item[method];
      if (!operation) {
        continue;
      }
      const name = `generate${casing.pascal(operation.operationId)}`;
      const parameters: Json[] = [...(item.parameters ?? []), ...(operation.parameters ?? [])];
      for (const [location, suffix] of Object.entries({path: "Path", query: "Query", header: "Headers", cookie: "Cookies"})) {
        const params = parameters.filter((param) => param.in === location);
        if (params.length > 0) {
          expected.set(name + suffix, {
            type: "object",
            required: params.filter(({required}) => required).map((param) => param.name),
            properties: Object.fromEntries(params.map((param) => [param.name, param.schema])),
          });
        }
      }
      content(name + "Body", operation.requestBody?.content, (schema) => writable(schema, spec), expected);
      const statuses = Object.entries<Json>(operation.responses).map(([status, response]) => {
        const suffix = status === "default" ? "Default" : status;
        return {status, schema: content(`${name}Status${suffix}`, response.content ?? {"": {}}, (schema) => schema, expected)};
      });
      const successes = statuses.filter(({status}) => status.startsWith("2"));
      expected.set(`${name}Response`, {anyOf: (successes.length > 0 ? successes : statuses).map(({schema}) => schema)});
    }
  }
  return expected;
}

function content(name: string, types: Json | undefined, change: (schema: Json) => Json, expected: Map<string, Json>): Json {
  const suffixes: Json = {"application/json": "Json", "application/xml": "Xml", "application/x-www-form-urlencoded": "FormUrlEncoded"};
  const schemas = Object.entries<Json>(types ?? {}).map(([type, {schema = {}}]) => {
    const isText = /xml|text/.test(type) && name.includes("Status");
    return [type, isText ? {type: "string"} : change(schema)] as const;
  });
  if (schemas.length > 1) {
    for (const [type, schema] of schemas) {
      expected.set(name + suffixes[type], schema);
    }
  }
  const whole = {anyOf: schemas.map(([, schema]) => schema)};
  if (schemas.length > 0) {
    expected.set(name, whole);
  }
  return whole;
}

/** Requests leave out read-only properties. */
function writable(schema: Json, spec: Json): Json {
  const target = schema.$ref ? spec.components.schemas[schema.$ref.split("/").pop()] : schema;
  const readOnly = Object.entries<Json>(target.properties ?? {}).filter(([, property]) => property.readOnly).map(([name]) => name);
  return readOnly.length === 0
    ? schema
    : {
        ...target,
        required: target.required?.filter((name: string) => !readOnly.includes(name)),
        properties: {...target.properties, ...Object.fromEntries(readOnly.map((name) => [name, false]))},
      };
}

/** What a value looks like when it is sent. */
function serialized(value: unknown): unknown {
  const text = JSON.stringify(value, (_, inner) => (typeof inner === "bigint" ? Number(inner) : inner instanceof Blob ? "file" : inner));
  return text === undefined ? undefined : JSON.parse(text);
}

for (const fixture of ["petstore", "hard"]) {
  test(`every function generated for ${fixture}.yaml returns values its schema accepts`, async () => {
    const {dir} = await generate(`valid-${fixture}`, `${fixture}.yaml`);
    expect(typeErrors(dir)).toEqual([]);

    const spec = Bun.YAML.parse(fs.readFileSync(path.join(import.meta.dir, `fixtures/${fixture}.yaml`), "utf8")) as Json;
    const ajv = new Ajv2020({strict: false, allErrors: true, logger: false, multipleOfPrecision: 9});
    addFormats(ajv);
    ajv.addSchema(spec, "spec");
    const absolute = (schema: Json): Json => JSON.parse(JSON.stringify(schema).replaceAll('"$ref":"#', '"$ref":"spec#'));

    const functions = (await import(path.join(dir, "mocks/index.ts"))) as Record<string, () => unknown>;
    const expected = expectations(spec);
    expect(Object.keys(functions).sort()).toEqual([...expected.keys()].sort());

    faker.seed(1);
    const failures: string[] = [];
    for (const [name, schema] of expected) {
      const validate = ajv.compile(absolute(schema));
      for (let run = 0; run < RUNS; run++) {
        const value = serialized(functions[name]!());
        if (!validate(value ?? null) && !(value === undefined && JSON.stringify(schema).includes("{}"))) {
          failures.push(`${name}: ${ajv.errorsText(validate.errors)} in ${JSON.stringify(value)}`);
          break;
        }
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);
}
