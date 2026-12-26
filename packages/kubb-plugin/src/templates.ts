import path from "node:path";

import {enumTypeName, pluginTsName} from "@kubb/plugin-ts";
import {ast, defineTemplate, type FileTarget, type TemplateContext} from "kubb/kit";

import {functionCode, helpersCode, helpersIn, identifiers, usesFaker, withoutOmitted} from "./code.js";
import {operationUnits, type Unit} from "./operations.js";
import type {PluginGenGen} from "./plugin.js";
import {Schemas, functionRef, refKey, type SchemaNode} from "./schemas.js";
import {writeValues} from "./values.js";

type Context = TemplateContext<PluginGenGen>;

/** The functions for one schema or operation, which share a file. */
interface Collected {
  /** The schema's name. Operations have none. */
  schema?: string;
  file: FileTarget;
  units: (Unit & {typeImport: ast.ImportNode | null})[];
}

const HELPERS_FILE = "genGenHelpers.ts";

// An override is unused only if nothing in the whole spec matches it. So the first two templates
// collect, and the last one, which Kubb runs once at the end, generates all files together.
const collected = (ctx: Context): Collected[] => ctx.memo(`${ctx.plugin.name}:collected`, () => [] as Collected[]) as Collected[];

export const schemaTemplate = defineTemplate<PluginGenGen>({
  kind: "Schema",
  render(node, ctx) {
    if (node.name) {
      const typeName = schemaTypeName(ctx, node.name, node.type === "enum");
      collected(ctx).push({
        schema: node.name,
        file: ctx.file(node),
        units: [
          {
            functionName: ctx.resolver.name(node.name),
            typeName,
            schema: asTyped(node),
            typeImport: ctx.from(pluginTsName).ref(node, typeName).import,
          },
        ],
      });
    }
    return null;
  },
});

export const operationTemplate = defineTemplate<PluginGenGen>({
  kind: "Operation",
  render(node, ctx) {
    const units = operationUnits(node, ctx.resolver, ctx.getResolver(pluginTsName));
    if (units.length > 0) {
      collected(ctx).push({
        file: ctx.file(node),
        units: units.map((unit) => ({...unit, typeImport: ctx.from(pluginTsName).ref(node, unit.typeName).import})),
      });
    }
    return null;
  },
});

export const outputTemplate = defineTemplate<PluginGenGen>({
  kind: "Operations",
  render(_, ctx) {
    const {options} = ctx;
    const files = collected(ctx);
    if (files.length === 0) {
      return null;
    }

    const functions = new Map<string, {name: string; file: string}>();
    const targets = new Map(ctx.schemas.flatMap((node) => (node.name ? [[node.name, asTyped(node)] as const] : [])));
    for (const {schema, file, units} of files) {
      for (const unit of units) {
        const key = schema ?? refKey(functionRef(unit.functionName));
        functions.set(key, {name: unit.functionName, file: file.path});
        targets.set(key, unit.schema);
      }
    }
    const schemas = new Schemas(targets, (name) => schemaTypeName(ctx, name, (targets.get(name)?.type ?? "enum") === "enum"));
    for (const {schema} of files) {
      if (schema && schemas.isEndless(ast.factory.createSchema({type: "ref", name: schema, ref: schema}))) {
        ctx.warn(`${schema} requires another ${schema} in every value, so no finite value exists for it.`);
      }
    }

    const units = files.flatMap((file) =>
      file.units.map((unit) => ({file, unit, schema: withoutOmitted(unit, schemas)})),
    );
    const {expressions, runtime, warnings} = writeValues(
      units.map(({file, unit, schema}) => ({
        typeName: unit.typeName,
        schema,
        circular: !!file.schema && schemas.isCircular(file.schema),
      })),
      {
        schemas,
        functionName: (key) => functions.get(key)?.name,
        overrides: options.fakerOverrides,
        strategy: options.fakerStrategy,
        deepMerge: options.deepMerge,
        omitOptional: options.optionalProperties === "omit",
      },
    );
    for (const warning of warnings) {
      ctx.warn(warning);
    }

    const sources = new Map(files.map((file) => [file, [] as ast.SourceNode[]]));
    units.forEach(({file, unit, schema}, index) => {
      const reuse = schema.type === "ref" ? functions.get(refKey(schema))?.name : undefined;
      const code = functionCode(unit, schema, expressions[index]!, schemas, reuse);
      sources.get(file)!.push(source(code, unit.functionName));
    });

    const helpers = helpersFile(ctx);
    const paths = new Map([...functions.values()].map(({name, file}) => [name, file]));
    const seeded = new Set<string>();
    const write = (file: FileTarget, code: ast.SourceNode[], types: ast.ImportNode[]): ast.FileNode => {
      const text = textOf(code);
      const imports = [
        ...types.map((node) => ({path: node.path, names: ast.file.getNames(node).map((name) => ({...name, space: "type" as const}))})),
        ...helpersIn(text).map((name) => ({path: helpers.path, names: [importName(name)]})),
        ...[...identifiers(text)].flatMap((name) => {
          const from = paths.get(name);
          return from ? [{path: from, names: [importName(name)]}] : [];
        }),
      ].filter((entry) => entry.path !== file.path);
      const seed = usesFaker(text) && options.seed !== undefined && !seeded.has(file.path);
      if (seed) {
        seeded.add(file.path);
      }
      return ast.factory.createFile({
        ...file,
        imports: [
          ...(usesFaker(text) ? [fakerImport(options.locale)] : []),
          ...imports.map((entry) => ast.factory.createImport({...entry, root: file.path})),
        ],
        sources: seed ? [source(`faker.seed(${JSON.stringify(options.seed)});`), ...code] : code,
      });
    };
    return [
      write(helpers, [source(helpersCode(runtime, textOf([...sources.values()].flat()), options.optionalProperties === "omit"))], []),
      ...files.map((file) =>
        write(file.file, sources.get(file)!, file.units.flatMap(({typeImport}) => typeImport ?? [])),
      ),
    ];
  },
});

/** The type that `@kubb/plugin-ts` writes for a named enum never has null, even if the schema does. */
const asTyped = (node: SchemaNode): SchemaNode => (node.type === "enum" ? {...node, nullable: false, nullish: false} : node);

function schemaTypeName(ctx: Context, name: string, isEnum: boolean): string {
  const enumOptions = ctx.requirePlugin(pluginTsName).options?.enum;
  return enumTypeName({resolver: ctx.getResolver(pluginTsName), name, enumOptions, isEnum});
}

/** Next to the generated files, or the same file when `output.mode` is `'file'`. */
function helpersFile(ctx: Context): FileTarget {
  const {root, options} = ctx;
  const file = ctx.resolver.file({name: "helpers", extname: ".ts", root, output: options.output});
  if (options.output.mode === "file") {
    return {baseName: file.baseName, path: file.path, meta: file.meta, banner: null, footer: null};
  }
  const target = path.join(path.dirname(file.path), HELPERS_FILE);
  return {baseName: HELPERS_FILE, path: target, meta: file.meta, banner: file.banner ?? null, footer: file.footer ?? null};
}

function source(code: string, name?: string): ast.SourceNode {
  return ast.factory.createSource({name, export: name !== undefined, nodes: [ast.factory.createText(code)]});
}

const textOf = (sources: ast.SourceNode[]): string =>
  sources.flatMap(({nodes}) => (nodes ?? []).map((node) => ("value" in node ? node.value : ""))).join("\n");

const importName = (name: string): ast.ModuleName => ({name, space: name === "GenGenOverrides" ? "type" : "value"});

function fakerImport(locale = ""): ast.ImportNode {
  const [language = "", ...region] = locale.split("_");
  const name = `faker${[language.toUpperCase(), ...region].join("_")}`;
  return ast.factory.createImport({
    names: [name === "faker" ? {name} : {name, alias: "faker"}],
    path: "@faker-js/faker",
  });
}
