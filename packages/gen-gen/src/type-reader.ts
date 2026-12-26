import ts from "typescript";

import type {Member, MembersDescription, Primitive, Shape, TypeDescription} from "./core.js";
import {createTypeText} from "./type-text.js";

/**
 * Answers the core's questions about types. Ids stay valid for the reader's lifetime.
 *
 * TypeScript lists a union's members in the order it first resolved them, so resolving a type early
 * can reorder the generated file. An id can stand for a type that is resolved only once the core
 * asks about it.
 */
export class TypeReader {
  readonly #checker: ts.TypeChecker;
  readonly #sourceFile: ts.SourceFile;
  readonly #warnIndexSignatures: boolean;
  readonly #text: (type: ts.Type) => string;
  readonly #types: (ts.Type | (() => ts.Type))[] = [];
  readonly #ids = new Map<ts.Type, number>();
  readonly #descriptions = new Map<number, TypeDescription>();

  constructor(program: ts.Program, sourceFile: ts.SourceFile, warnIndexSignatures: boolean) {
    this.#warnIndexSignatures = warnIndexSignatures;
    this.#checker = program.getTypeChecker();
    this.#text = createTypeText(program, sourceFile);
    this.#sourceFile = sourceFile;
  }

  id(type: ts.Type): number {
    let id = this.#ids.get(type);
    if (id === undefined) {
      id = this.#types.push(type) - 1;
      this.#ids.set(type, id);
    }
    return id;
  }

  #lazyId(resolve: () => ts.Type): number {
    return this.#types.push(resolve) - 1;
  }

  describe(id: number): TypeDescription {
    let description = this.#descriptions.get(id);
    if (!description) {
      const type = this.#type(id);
      const text = this.#text(type);
      description = {text, alias: type.aliasSymbol?.getName(), shape: this.#shape(type, text)};
      this.#descriptions.set(id, description);
    }
    return description;
  }

  members(id: number): MembersDescription {
    const type = this.#type(id);
    const hasIndex = (kind: ts.IndexKind): boolean =>
      this.#warnIndexSignatures && this.#checker.getIndexTypeOfType(type, kind) !== undefined;
    return {
      string_index: hasIndex(ts.IndexKind.String),
      number_index: hasIndex(ts.IndexKind.Number),
      properties: this.#checker.getPropertiesOfType(type).map((property) => {
        const declaration = property.valueDeclaration ?? property.declarations?.[0] ?? this.#sourceFile;
        return {
          name: property.name,
          ty: this.#lazyId(() => this.#checker.getTypeOfSymbolAtLocation(property, declaration)),
          declared: getDeclaredTypeText(declaration, this.#sourceFile),
          optional: isOptionalProperty(property),
          ignored: hasGenGenIgnoreTag(declaration, this.#sourceFile),
        };
      }),
    };
  }

  #type(id: number): ts.Type {
    const type = this.#types[id];
    if (!type) {
      throw new Error(`Unknown type id: ${id}`);
    }
    if (typeof type !== "function") {
      return type;
    }
    const resolved = type();
    this.#types[id] = resolved;
    return resolved;
  }

  #shape(type: ts.Type, text: string): Shape {
    const branded = getBrandedPrimitiveKind(type);
    if (branded) {
      return {kind: "branded", base: branded};
    }

    const values = getEnumLiteralExpressions(type, this.#checker);
    if (values.length > 0) {
      return {kind: "enum", values};
    }

    const literal = getLiteral(type);
    if (literal) {
      return {kind: "literal", ...literal};
    }

    const primitive = getPrimitiveKind(type);
    if (primitive) {
      return {kind: "primitive", of: primitive};
    }
    if (type.flags & ts.TypeFlags.Null) {
      return {kind: "null"};
    }
    if (type.flags & ts.TypeFlags.Undefined) {
      return {kind: "undefined"};
    }
    if (type.isUnion()) {
      return {kind: "union", members: type.types.map((member) => this.#member(member))};
    }
    if (text === "string" || text === "number" || text === "boolean" || text === "bigint") {
      return {kind: "primitive", of: text};
    }
    if (this.#checker.isArrayType(type) || this.#checker.isTupleType(type)) {
      const reference = type as ts.TypeReference;
      const isEmptyTuple =
        this.#checker.isTupleType(type) && (reference.target as ts.TupleType).elementFlags.length === 0;
      return {
        kind: "array",
        item: isEmptyTuple ? undefined : this.#lazyId(() => this.#checker.getTypeArguments(reference)[0]!),
      };
    }
    if (isDateType(type)) {
      return {kind: "date"};
    }
    if (type.flags & ts.TypeFlags.Any) {
      return {kind: "any"};
    }
    if (type.flags & ts.TypeFlags.Unknown) {
      return {kind: "unknown"};
    }
    return {kind: type.flags & ts.TypeFlags.Object ? "object" : "opaque"};
  }

  #member(type: ts.Type): Member {
    if (type.flags & ts.TypeFlags.Null) {
      return {kind: "null"};
    }
    if (type.flags & ts.TypeFlags.Undefined) {
      return {kind: "undefined"};
    }
    const literal = getLiteral(type);
    return literal ? {kind: "literal", ...literal, ty: this.id(type)} : {kind: "other", ty: this.id(type)};
  }
}

function getLiteral(type: ts.Type): { of: Primitive; value: string } | null {
  if (type.isStringLiteral()) {
    return {of: "string", value: JSON.stringify(type.value)};
  }
  if (type.isNumberLiteral()) {
    return {of: "number", value: String(type.value)};
  }
  if (type.flags & ts.TypeFlags.BooleanLiteral) {
    return {of: "boolean", value: (type as ts.Type & { intrinsicName: string }).intrinsicName};
  }
  return null;
}

function getBrandedPrimitiveKind(type: ts.Type): Primitive | null {
  if ((type.flags & ts.TypeFlags.Intersection) === 0) {
    return null;
  }

  const intersection = type as ts.IntersectionType;
  let primitiveKind: Primitive | null = null;

  for (const member of intersection.types) {
    const memberPrimitive = getPrimitiveKind(member);
    if (memberPrimitive) {
      if (primitiveKind && primitiveKind !== memberPrimitive) {
        return null;
      }
      primitiveKind = memberPrimitive;
      continue;
    }

    const isBrandLikeObject =
      (member.flags & ts.TypeFlags.Object) !== 0 ||
      (member.flags & ts.TypeFlags.Any) !== 0 ||
      (member.flags & ts.TypeFlags.Unknown) !== 0;
    if (!isBrandLikeObject) {
      return null;
    }
  }

  return primitiveKind;
}

function getPrimitiveKind(type: ts.Type): Primitive | null {
  if ((type.flags & ts.TypeFlags.String) !== 0 || type.isStringLiteral()) {
    return "string";
  }
  if ((type.flags & ts.TypeFlags.Number) !== 0 || type.isNumberLiteral()) {
    return "number";
  }
  if ((type.flags & ts.TypeFlags.Boolean) !== 0 || (type.flags & ts.TypeFlags.BooleanLiteral) !== 0) {
    return "boolean";
  }
  if ((type.flags & ts.TypeFlags.BigInt) !== 0) {
    return "bigint";
  }
  return null;
}

function getEnumLiteralExpressions(type: ts.Type, checker: ts.TypeChecker): string[] {
  const declaration = getEnumDeclaration(type);
  if (!declaration) {
    return [];
  }

  const expressions: string[] = [];
  let nextNumeric = 0;
  for (const member of declaration.members) {
    const value = getEnumMemberValue(member, checker, nextNumeric);
    if (typeof value === "number") {
      expressions.push(String(value));
      nextNumeric = value + 1;
      continue;
    }
    if (typeof value === "string") {
      expressions.push(JSON.stringify(value));
      continue;
    }
  }

  return [...new Set(expressions)];
}

function getEnumDeclaration(type: ts.Type): ts.EnumDeclaration | undefined {
  const symbols = [type.aliasSymbol, type.getSymbol()].filter((symbol): symbol is ts.Symbol => !!symbol);

  for (const symbol of symbols) {
    for (const declaration of symbol.declarations ?? []) {
      if (ts.isEnumDeclaration(declaration)) {
        return declaration;
      }
      if (ts.isEnumMember(declaration) && ts.isEnumDeclaration(declaration.parent)) {
        return declaration.parent;
      }
    }
  }

  if ((type.flags & ts.TypeFlags.Union) !== 0) {
    const union = type as ts.UnionType;
    for (const member of union.types) {
      const declaration = getEnumDeclaration(member);
      if (declaration) {
        return declaration;
      }
    }
  }

  return undefined;
}

function getEnumMemberValue(
  member: ts.EnumMember,
  checker: ts.TypeChecker,
  nextNumeric: number,
): string | number | undefined {
  const constantValue = checker.getConstantValue(member);
  if (typeof constantValue === "string" || typeof constantValue === "number") {
    return constantValue;
  }

  if (!member.initializer) {
    return nextNumeric;
  }

  if (ts.isStringLiteral(member.initializer) || ts.isNoSubstitutionTemplateLiteral(member.initializer)) {
    return member.initializer.text;
  }

  if (ts.isNumericLiteral(member.initializer)) {
    return Number(member.initializer.text);
  }

  if (ts.isPrefixUnaryExpression(member.initializer) && ts.isNumericLiteral(member.initializer.operand)) {
    const value = Number(member.initializer.operand.text);
    if (member.initializer.operator === ts.SyntaxKind.MinusToken) {
      return -value;
    }
    if (member.initializer.operator === ts.SyntaxKind.PlusToken) {
      return value;
    }
  }

  return undefined;
}

function getDeclaredTypeText(declaration: ts.Node, sourceFile: ts.SourceFile): string | undefined {
  if (
    ts.isPropertySignature(declaration) ||
    ts.isPropertyDeclaration(declaration) ||
    ts.isParameter(declaration) ||
    ts.isTypeAliasDeclaration(declaration)
  ) {
    return declaration.type?.getText(sourceFile);
  }

  return undefined;
}

export function hasGenGenIgnoreTag(node: ts.Node, sourceFile?: ts.SourceFile): boolean {
  if (ts.getJSDocTags(node).some((tag) => tag.tagName.text === "gen-gen-ignore")) {
    return true;
  }

  const file = sourceFile ?? node.getSourceFile();
  const fullText = file.getFullText();
  const leading = ts.getLeadingCommentRanges(fullText, node.getFullStart()) ?? [];
  return leading.some((range) => fullText.slice(range.pos, range.end).includes("@gen-gen-ignore"));
}

function isOptionalProperty(symbol: ts.Symbol): boolean {
  return (symbol.flags & ts.SymbolFlags.Optional) !== 0;
}

function isDateType(type: ts.Type): boolean {
  return type.symbol?.getName() === "Date";
}
