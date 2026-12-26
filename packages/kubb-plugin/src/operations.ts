import type {ResolverTs} from "@kubb/plugin-ts";
import {buildParams} from "@kubb/plugin-ts";
import {ast} from "kubb/kit";

import type {ResolverGenGen} from "./plugin.js";
import {functionRef, type SchemaNode} from "./schemas.js";

/** A function to generate for a schema or for a part of an operation. */
export interface Unit {
  functionName: string;
  /** The TypeScript type that `@kubb/plugin-ts` gives the same thing. */
  typeName: string;
  schema: SchemaNode;
  /** Properties the type leaves out, such as read-only ones in a request. */
  omit?: readonly string[];
  /** Whether the type may include undefined, as for a request body that isn't required. */
  optional?: boolean;
}

/** What to generate for an operation: its parameters, request body and responses. */
export function operationUnits(node: ast.OperationNode, names: ResolverGenGen, types: ResolverTs): Unit[] {
  const parameters = (["path", "query", "header", "cookie"] as const).flatMap((location): Unit[] => {
    const params = parametersIn(node, location);
    const first = params[0];
    if (!first) {
      return [];
    }
    const method = ({path: "path", query: "query", header: "headers", cookie: "cookies"} as const)[location];
    return [
      {
        functionName: names.param[method](node, first),
        typeName: types.param[method](node, first),
        schema: buildParams({params}),
      },
    ];
  });

  const body = contentUnits(
    node.requestBody?.content ?? [],
    names.response.body(node),
    types.response.body(node),
  ).map((unit) => ({...unit, optional: !node.requestBody?.required}));

  const responses = node.responses.map((response) => {
    const content = response.content ?? [];
    return {
      status: String(response.statusCode),
      functionName: names.response.status(node, response.statusCode),
      units: contentUnits(
        content.map((entry) => clientContent(entry, content)),
        names.response.status(node, response.statusCode),
        types.response.status(node, response.statusCode),
      ),
    };
  });

  const units = [...parameters, ...body, ...responses.flatMap((response) => response.units)];
  const withBody = responses.filter((response) => response.units.length > 0);
  const successes = withBody.filter(({status}) => /^2/.test(status));
  const answers = (successes.length > 0 ? successes : withBody).map(({functionName}) => functionRef(functionName));

  // plugin-ts leaves the response type out when a schema the responses use has the same name.
  const responseType = types.response.response(node);
  const used = node.responses.flatMap(({content}) => content ?? []).flatMap(({schema}) => (schema ? [...ast.graph.getRefNames(schema)] : []));
  if (answers.length > 0 && !used.some((name) => types.name(name) === responseType)) {
    units.push({functionName: names.response.response(node), typeName: responseType, schema: oneOf(answers)});
  }
  return units;
}

const oneOf = (members: SchemaNode[]): SchemaNode =>
  members.length === 1 ? members[0]! : ast.factory.createSchema({type: "union", members});

function parametersIn(node: ast.OperationNode, location: "path" | "query" | "header" | "cookie"): ast.ParameterNode[] {
  const inLocation = node.parameters.filter((param) => param.in === location || (location === "query" && param.in === "querystring"));
  return inLocation.filter((param, index) => inLocation.findIndex(({name}) => name === param.name) === index);
}

/** One unit for a single content type. For more, one for each and one that picks between them. */
function contentUnits(content: ast.ContentNode[], functionName: string, typeName: string): Unit[] {
  const entries = content.flatMap(({schema, contentType, keysToOmit}) => (schema ? [{schema, contentType, omit: keysToOmit ?? undefined}] : []));
  if (entries.length < 2) {
    return entries.map(({schema, omit}) => ({functionName, typeName, schema, omit}));
  }
  const taken = new Set<string>();
  const variants = entries.map(({schema, contentType, omit}): Unit => {
    const base = contentTypeSuffix(contentType);
    let suffix = base;
    for (let count = 2; taken.has(suffix); count++) {
      suffix = `${base}${count}`;
    }
    taken.add(suffix);
    return {functionName: withSuffix(functionName, suffix), typeName: withSuffix(typeName, suffix), schema, omit};
  });
  return [...variants, {functionName, typeName, schema: oneOf(variants.map((variant) => functionRef(variant.functionName)))}];
}

// The rest repeats how `@kubb/plugin-ts` names and types the contents of a request or response,
// because it doesn't export that. `types.test.ts` type-checks the result against its output.

function contentTypeSuffix(contentType: string): string {
  const base = contentType.split(";")[0]!.trim();
  const known: Record<string, string> = {
    "application/json": "Json",
    "multipart/form-data": "FormData",
    "application/x-www-form-urlencoded": "FormUrlEncoded",
  };
  const words = (base.split("/").pop() ?? base).split(/[^a-zA-Z0-9]+/).filter(Boolean);
  return known[base] ?? (words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join("") || "Unknown");
}

function withSuffix(name: string, suffix: string): string {
  if (!name.endsWith("Data")) {
    return name + suffix;
  }
  const base = name.slice(0, -"Data".length);
  return suffix.endsWith("Data") ? base + suffix : `${base}${suffix}Data`;
}

const STREAMS = ["application/jsonl", "application/x-ndjson", "application/json-seq", "text/event-stream"];

/** A response's content as Kubb's clients return it: a string for text and a `Blob` for binary data. */
function clientContent(entry: ast.ContentNode, all: ast.ContentNode[]): ast.ContentNode {
  const {contentType, schema} = entry;
  if (!schema || entry.stream) {
    return entry;
  }
  const as = (type: "blob" | "string" | "void"): ast.ContentNode => ({...entry, schema: ast.factory.createSchema({type}), keysToOmit: null});
  const base = ast.mediaType.getBase(contentType);
  if (base === "") {
    return as("void");
  }
  const isJson = ast.mediaType.isJson(base);
  const resolved = ast.ref.getSchema(schema);
  if (/^(image|audio|video)\/|^application\/(octet-stream|pdf)$/.test(base) && !isJson) {
    return resolved.type === "blob" ? entry : as("blob");
  }
  const isPlain = !isJson && !base.includes("*");
  if (resolved.type === "blob") {
    return isPlain && !all.every((other) => other.schema?.type === "blob") ? as("string") : entry;
  }
  if (resolved.primitive === "string") {
    return entry;
  }
  const isText = base.startsWith("text/") && !STREAMS.includes(base);
  if (!isText && ["unknown", "any", "void"].includes(resolved.type)) {
    return entry;
  }
  const isForm = base === "multipart/form-data" || base === "application/x-www-form-urlencoded";
  const isVendorJson = /^[^/]+\/vnd\./.test(base) && !/(xml|yaml|yml|csv)$/.test(base);
  return isText || (isPlain && !isForm && !isVendorJson && !STREAMS.includes(base)) ? as("string") : entry;
}
