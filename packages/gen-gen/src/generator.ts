import fs from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

import {runCore, type CoreRequest, type Rule, type Site} from "./core.js";
import {TypeReader, hasGenGenIgnoreTag} from "./type-reader.js";

export interface GenerateOptions {
  input?: string;
  cwd?: string;
  write?: boolean;
  failOnWarn?: boolean;
  /** Supplies the program to read types from, instead of a new one. */
  languageService?: Pick<ts.LanguageService, "getProgram">;
}

export type FakerOverrideInput = string | ((faker: typeof import("@faker-js/faker").faker) => unknown);
export type FakerStrategyResult = FakerOverrideInput;
export type FakerStrategyHook = (context: FakerStrategyContext) => FakerStrategyResult | undefined;

export interface FakerStrategyContext {
  rootTypeText: string;
  propertyPath: string[];
  propertyName?: string;
  path: string;
  typeText: string;
  aliasTypeText?: string;
  declaredTypeText?: string;
}

export interface GenerateResult {
  inputPath: string;
  changed: boolean;
  content: string;
  watchedFiles: string[];
  warnings: string[];
}

export interface PropertyPolicy {
  optionalProperties: "include" | "omit";
  indexSignatures: "ignore" | "warn";
}

export interface GenGenConfigOptions {
  deepMerge?: boolean;
  optionalProperties?: "include" | "omit";
  indexSignatures?: "ignore" | "warn";
}

export const DEFAULT_INPUT = "data-gen.ts";
const DEFAULT_MARKER_TEXT = "Generated below - DO NOT EDIT";
export const COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowJs: true,
  skipLibCheck: true,
  strict: true,
  noEmit: true,
};
const DEFAULT_PROPERTY_POLICY: PropertyPolicy = {
  optionalProperties: "include",
  indexSignatures: "ignore",
};

export async function generateDataFile(options: GenerateOptions = {}): Promise<GenerateResult> {
  const cwd = options.cwd ?? process.cwd();
  const inputPath = path.resolve(cwd, options.input ?? DEFAULT_INPUT);
  const write = options.write ?? true;

  const original = await fs.readFile(inputPath, "utf8");
  const parsed = readInputFile(inputPath, options.languageService);
  const {fakerStrategy, reader} = parsed;
  const generated = runCore(
    {source: original, ...parsed.request},
    {
      describe: (id) => reader.describe(id),
      members: (id) => reader.members(id),
      strategy: (site) => (fakerStrategy ? runStrategy(fakerStrategy, site) : undefined),
    },
  );
  const warnings = [...parsed.warnings, ...generated.warnings];
  if (options.failOnWarn && warnings.length > 0) {
    throw new Error(buildFailOnWarnMessage(warnings));
  }

  const next = generated.content;
  const changed = original !== next;
  if (write && changed) {
    await fs.writeFile(inputPath, next, "utf8");
  }

  return {
    inputPath,
    changed,
    content: next,
    watchedFiles: parsed.watchedFiles,
    warnings,
  };
}

function buildFailOnWarnMessage(warnings: string[]): string {
  return `Generation failed due to warnings:\n${warnings.map((warning) => `- ${warning}`).join("\n")}`;
}

function resolvePropertyPolicy(policy: Partial<PropertyPolicy> | undefined): PropertyPolicy {
  return {
    optionalProperties: policy?.optionalProperties ?? DEFAULT_PROPERTY_POLICY.optionalProperties,
    indexSignatures: policy?.indexSignatures ?? DEFAULT_PROPERTY_POLICY.indexSignatures,
  };
}

function runStrategy(strategy: FakerStrategyHook, site: Site): Rule | undefined {
  const result = strategy({
    rootTypeText: site.rootTypeText,
    propertyPath: site.propertyPath,
    propertyName: site.propertyPath[site.propertyPath.length - 1],
    path: site.propertyPath.join("."),
    typeText: site.typeText,
    aliasTypeText: site.aliasTypeText ?? undefined,
    declaredTypeText: site.declaredTypeText ?? undefined,
  });
  return result ? toRule(result) : undefined;
}

function readInputFile(
  inputPath: string,
  languageService?: GenerateOptions["languageService"],
): {
  request: Omit<CoreRequest, "source">;
  reader: TypeReader;
  warnings: string[];
  watchedFiles: string[];
  fakerStrategy: FakerStrategyHook | undefined;
} {
  const program = languageService
    ? languageService.getProgram()!
    : ts.createProgram([inputPath], COMPILER_OPTIONS);
  const sourceFile = program.getSourceFile(inputPath);
  if (!sourceFile) {
    throw new Error(`Unable to load source file: ${inputPath}`);
  }

  const checker = program.getTypeChecker();
  const warnings: string[] = [];
  const config = collectGenGenConfig(sourceFile);
  const policy = resolvePropertyPolicy(config);
  const reader = new TypeReader(checker, sourceFile, policy.indexSignatures === "warn");
  const targets = collectImportedTargets(sourceFile, checker, reader, warnings);

  const concreteGenericNodes = collectConcreteGenericNodes(sourceFile);
  for (const node of concreteGenericNodes) {
    const type = checker.getTypeFromTypeNode(node);
    const typeText = node.getText(sourceFile);
    if (isIgnoredType(type)) {
      warnings.push(`Skipped ConcreteGenerics entry \"${typeText}\": marked with @gen-gen-ignore.`);
      continue;
    }

    if (!isGeneratableRootType(type, checker)) {
      warnings.push(`Skipped ConcreteGenerics entry \"${typeText}\": only object types are supported for generators.`);
      continue;
    }

    targets.push({
      functionName: `generate${buildFunctionSuffixFromTypeNode(node)}`,
      typeText,
      ty: reader.id(type),
    });
  }

  const overrides = collectFakerOverrides(sourceFile, warnings);
  const watchedFiles = program
    .getSourceFiles()
    .map((file) => path.resolve(file.fileName))
    .filter((fileName) => !fileName.includes("/node_modules/") && !fileName.endsWith(".d.ts"));

  const fakerStrategy = collectFakerStrategy(sourceFile);
  return {
    request: {
      marker: DEFAULT_MARKER_TEXT,
      targets,
      include: collectTupleTypeEntries(sourceFile, "IncludeGenerators"),
      exclude: collectTupleTypeEntries(sourceFile, "ExcludeGenerators"),
      overrides: Object.entries(overrides).map(([sourceKey, rule]) => ({sourceKey, rule})),
      hasStrategy: fakerStrategy !== undefined,
      deepMerge: config.deepMerge ?? true,
      omitOptional: policy.optionalProperties === "omit",
      warnIndexSignatures: policy.indexSignatures === "warn",
    },
    reader,
    warnings,
    watchedFiles,
    fakerStrategy,
  };
}

function collectGenGenConfig(sourceFile: ts.SourceFile): Partial<GenGenConfigOptions> {
  for (const statement of sourceFile.statements) {
    if (
      ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.length === 1
    ) {
      const decl = statement.declarationList.declarations[0]!;
      if (
        ts.isIdentifier(decl.name) &&
        decl.name.text === "GenGenConfig" &&
        decl.initializer
      ) {
        // Unwrap `as const` if present
        let init = decl.initializer;
        if (ts.isAsExpression(init)) init = init.expression;

        if (ts.isObjectLiteralExpression(init)) {
          const config: Partial<GenGenConfigOptions> = {};
          for (const prop of init.properties) {
            if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
            const key = prop.name.text;
            const val = prop.initializer;
            if (key === "deepMerge" && (val.kind === ts.SyntaxKind.TrueKeyword || val.kind === ts.SyntaxKind.FalseKeyword)) {
              config.deepMerge = val.kind === ts.SyntaxKind.TrueKeyword;
            } else if ((key === "optionalProperties" || key === "indexSignatures") && ts.isStringLiteral(val)) {
              (config as Record<string, unknown>)[key] = val.text;
            }
          }
          return config;
        }
      }
    }
  }
  return {};
}

function collectImportedTargets(
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  reader: TypeReader,
  warnings: string[],
): CoreRequest["targets"] {
  const targets: CoreRequest["targets"] = [];

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) {
      continue;
    }

    const clause = statement.importClause;
    if (!clause?.namedBindings || !ts.isNamedImports(clause.namedBindings)) {
      continue;
    }

    for (const element of clause.namedBindings.elements) {
      if (clause.isTypeOnly || element.isTypeOnly) {
        const symbol = checker.getSymbolAtLocation(element.name);
        if (!symbol) {
          warnings.push(`Skipped imported type \"${element.name.text}\": unable to resolve symbol.`);
          continue;
        }

        const resolvedSymbol = (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol;
        if (isGenericDeclaration(resolvedSymbol)) {
          warnings.push(`Skipped imported type \"${element.name.text}\": generic type requires ConcreteGenerics entry.`);
          continue;
        }
        if (isIgnoredSymbol(resolvedSymbol)) {
          warnings.push(`Skipped imported type \"${element.name.text}\": marked with @gen-gen-ignore.`);
          continue;
        }

        const resolvedType = checker.getDeclaredTypeOfSymbol(resolvedSymbol);
        if (!isGeneratableRootType(resolvedType, checker)) {
          warnings.push(`Skipped imported type \"${element.name.text}\": only object types are supported for generators.`);
          continue;
        }

        targets.push({
          functionName: `generate${element.name.text}`,
          typeText: element.name.text,
          ty: reader.id(resolvedType),
        });
      }
    }
  }

  return targets;
}

function collectConcreteGenericNodes(sourceFile: ts.SourceFile): ts.TypeNode[] {
  for (const statement of sourceFile.statements) {
    if (!ts.isTypeAliasDeclaration(statement)) {
      continue;
    }

    if (statement.name.text !== "ConcreteGenerics") {
      continue;
    }

    if (!ts.isTupleTypeNode(statement.type)) {
      return [];
    }

    return [...statement.type.elements];
  }

  return [];
}

function collectTupleTypeEntries(sourceFile: ts.SourceFile, aliasName: string): string[] {
  for (const statement of sourceFile.statements) {
    if (!ts.isTypeAliasDeclaration(statement)) {
      continue;
    }

    if (statement.name.text !== aliasName) {
      continue;
    }

    if (!ts.isTupleTypeNode(statement.type)) {
      return [];
    }

    return statement.type.elements.map((element) => element.getText(sourceFile));
  }

  return [];
}

function collectFakerOverrides(sourceFile: ts.SourceFile, warnings: string[]): Record<string, Rule> {
  const overrides: Record<string, Rule> = {};

  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }

    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== "FakerOverrides") {
        continue;
      }

      const objectLiteral = declaration.initializer
        ? unwrapObjectLiteralExpression(declaration.initializer)
        : undefined;
      if (!objectLiteral) {
        warnings.push("Ignored FakerOverrides: expected an object literal.");
        continue;
      }

      for (const property of objectLiteral.properties) {
        if (!ts.isPropertyAssignment(property)) {
          continue;
        }

        const key = getObjectPropertyName(property.name);
        if (!key) {
          warnings.push("Ignored FakerOverrides property: only identifier and string-literal keys are supported.");
          continue;
        }

        const initializer = property.initializer;
        const functionSpec = extractFunctionOverrideSpec(initializer, sourceFile);
        if (functionSpec) {
          overrides[key] = functionSpec;
          continue;
        }

        overrides[key] = {
          expression: initializer.getText(sourceFile),
          invokeMode: "raw",
        };
      }
    }
  }

  return overrides;
}

function collectFakerStrategy(sourceFile: ts.SourceFile): FakerStrategyHook | undefined {
  for (const statement of sourceFile.statements) {
    let funcText: string | undefined;

    // Handle: const FakerStrategy = (ctx) => { ... }
    if (ts.isVariableStatement(statement)) {
      const decl = statement.declarationList.declarations[0];
      if (
        decl &&
        ts.isIdentifier(decl.name) &&
        decl.name.text === "FakerStrategy" &&
        decl.initializer
      ) {
        funcText = decl.initializer.getText(sourceFile);
      }
    }

    // Handle: function FakerStrategy(ctx) { ... }
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === "FakerStrategy") {
      funcText = statement.getText(sourceFile);
      // Convert to expression form for eval
      funcText = funcText.replace(/^function\s+FakerStrategy/, "function");
    }

    if (funcText) {
      try {
        // eslint-disable-next-line no-eval
        const fn = eval(`(${funcText})`);
        if (typeof fn === "function") return fn as FakerStrategyHook;
      } catch {
        // ignore eval errors
      }
    }
  }
  return undefined;
}

function unwrapObjectLiteralExpression(expression: ts.Expression): ts.ObjectLiteralExpression | undefined {
  if (ts.isObjectLiteralExpression(expression)) {
    return expression;
  }

  if (ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression) || ts.isParenthesizedExpression(expression)) {
    return unwrapObjectLiteralExpression(expression.expression);
  }

  return undefined;
}

function getObjectPropertyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) {
    return name.text;
  }

  return null;
}

function toRule(input: FakerOverrideInput): Rule {
  if (typeof input === "function") {
    if (input.length > 0) {
      return {
        expression: input.toString(),
        invokeMode: "callWithFaker",
      };
    }

    // Zero-arg arrow function: extract the body expression to inline it
    const fnStr = input.toString();

    // Expression-body arrow: () => expr (not block-body arrows starting with {)
    const exprBodyMatch = fnStr.match(/^\(\)\s*=>\s*([^{].+)$/s);
    if (exprBodyMatch?.[1]) {
      return {
        expression: exprBodyMatch[1].trim(),
        invokeMode: "raw",
      };
    }

    return {
      expression: fnStr,
      invokeMode: "call",
    };
  }

  return {
    expression: input,
    invokeMode: "raw",
  };
}

function extractFunctionOverrideSpec(
  expression: ts.Expression,
  sourceFile: ts.SourceFile,
): Rule | null {
  if (ts.isArrowFunction(expression)) {
    if (expression.parameters.length === 0) {
      if (ts.isParenthesizedExpression(expression.body)) {
        return {
          expression: expression.body.expression.getText(sourceFile),
          invokeMode: "raw",
        };
      }
      if (ts.isBlock(expression.body)) {
        const statements = expression.body.statements;
        const firstStatement = statements[0];
        if (statements.length === 1 && firstStatement && ts.isReturnStatement(firstStatement)) {
          const returnExpr = firstStatement.expression;
          if (returnExpr) {
            return {
              expression: returnExpr.getText(sourceFile),
              invokeMode: "raw",
            };
          }
        }
      }
      if (ts.isExpression(expression.body)) {
        return {
          expression: expression.body.getText(sourceFile),
          invokeMode: "raw",
        };
      }
    }

    return {
      expression: expression.getText(sourceFile),
      invokeMode: expression.parameters.length > 0 ? "callWithFaker" : "call",
    };
  }

  if (ts.isFunctionExpression(expression)) {
    if (expression.parameters.length === 0 && expression.body.statements.length === 1) {
      const firstStatement = expression.body.statements[0];
      if (!firstStatement) {
        return null;
      }
      if (ts.isReturnStatement(firstStatement) && firstStatement.expression) {
        return {
          expression: firstStatement.expression.getText(sourceFile),
          invokeMode: "raw",
        };
      }
    }

    return {
      expression: expression.getText(sourceFile),
      invokeMode: expression.parameters.length > 0 ? "callWithFaker" : "call",
    };
  }

  if (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression)) {
    return {
      expression: `${expression.getText(sourceFile)}()`,
      invokeMode: "raw",
    };
  }

  return null;
}

function isGenericDeclaration(symbol: ts.Symbol): boolean {
  return (symbol.declarations ?? []).some((declaration) => {
    if (
      ts.isTypeAliasDeclaration(declaration) ||
      ts.isInterfaceDeclaration(declaration) ||
      ts.isClassDeclaration(declaration)
    ) {
      return (declaration.typeParameters?.length ?? 0) > 0;
    }

    return false;
  });
}

function isGeneratableRootType(type: ts.Type, checker: ts.TypeChecker): boolean {
  if ((type.flags & ts.TypeFlags.Union) !== 0) {
    const union = type as ts.UnionType;
    const concrete = union.types.filter(
      (member) => (member.flags & ts.TypeFlags.Null) === 0 && (member.flags & ts.TypeFlags.Undefined) === 0,
    );
    return concrete.length > 0 && concrete.every((member) => isGeneratableRootType(member, checker));
  }

  if ((type.flags & ts.TypeFlags.Intersection) !== 0) {
    const intersection = type as ts.IntersectionType;
    return intersection.types.every((member) => isGeneratableRootType(member, checker));
  }

  if ((type.flags & ts.TypeFlags.Object) === 0) {
    return false;
  }

  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    return false;
  }

  return true;
}

function isIgnoredType(type: ts.Type): boolean {
  if (type.aliasSymbol && isIgnoredSymbol(type.aliasSymbol)) {
    return true;
  }

  const symbol = type.getSymbol();
  if (symbol && isIgnoredSymbol(symbol)) {
    return true;
  }

  return false;
}

function isIgnoredSymbol(symbol: ts.Symbol): boolean {
  return (symbol.declarations ?? []).some((declaration) => hasGenGenIgnoreTag(declaration));
}

function buildFunctionSuffixFromTypeNode(node: ts.TypeNode): string {
  if (ts.isTypeReferenceNode(node)) {
    const baseName = getEntityNameText(node.typeName);
    if (!node.typeArguments || node.typeArguments.length === 0) {
      return sanitizeIdentifier(baseName);
    }

    const argumentParts = node.typeArguments.map((argument) => buildFunctionSuffixFromTypeNode(argument));
    return sanitizeIdentifier(`${argumentParts.join("")}${baseName}`);
  }

  if (ts.isArrayTypeNode(node)) {
    return sanitizeIdentifier(`${buildFunctionSuffixFromTypeNode(node.elementType)}Array`);
  }

  if (ts.isParenthesizedTypeNode(node)) {
    return buildFunctionSuffixFromTypeNode(node.type);
  }

  if (ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node)) {
    return sanitizeIdentifier(node.types.map((type) => buildFunctionSuffixFromTypeNode(type)).join(""));
  }

  return sanitizeIdentifier(node.getText());
}

function getEntityNameText(entityName: ts.EntityName): string {
  if (ts.isIdentifier(entityName)) {
    return entityName.text;
  }

  return entityName.right.text;
}

function sanitizeIdentifier(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_$]/g, "");
  return cleaned.length > 0 ? cleaned : "Type";
}

