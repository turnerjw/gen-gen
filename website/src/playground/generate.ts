import {
  COMPILER_OPTIONS,
  generateSource,
  isGeneratableRootType,
} from "@gen-gen/generate-source";
import {hasGenGenIgnoreTag} from "@gen-gen/type-reader";
import ts from "typescript";

import {splitOutput} from "./data-gen";

export interface PlaygroundInput {
  /** The text of `types.ts`. */
  types: string;
  /** The text of `data-gen.ts`. */
  dataGen: string;
}

export interface PlaygroundResult {
  /** The new `data-gen.ts`, byte for byte what the CLI writes. */
  content: string;
  /** What the CLI prints. */
  warnings: string[];
  /** TypeScript's errors, which the CLI leaves to your editor. */
  errors: string[];
  /** Types that `types.ts` exports and `data-gen.ts` doesn't import. */
  notImported: string[];
  /** Types that the generated code writes as `import("./types").Name`, because `data-gen.ts` doesn't import them. */
  namedByImport: string[];
}

export type Generate = (input: PlaygroundInput) => PlaygroundResult;

const TYPES = "/types.ts";
const DATA_GEN = "/data-gen.ts";
const LIB = "/lib/";

/**
 * The real generator over two files in memory. `libs` maps the names of TypeScript's own
 * declaration files, such as `lib.dom.d.ts`, to their text.
 */
export function createGenerate(core: WebAssembly.Module, libs: Record<string, string>): Generate {
  const parsedLibs = new Map<string, ts.SourceFile>();

  return ({types, dataGen}) => {
    const files: Record<string, string> = {[TYPES]: types, [DATA_GEN]: dataGen};

    const host: ts.CompilerHost = {
      fileExists: (file) => file in files,
      readFile: (file) => files[file],
      getSourceFile(file, options) {
        const text = files[file];
        if (text !== undefined) {
          return ts.createSourceFile(file, text, options);
        }
        if (!file.startsWith(LIB)) {
          return undefined;
        }
        let lib = parsedLibs.get(file);
        if (!lib) {
          const libText = libs[file.slice(LIB.length)];
          if (libText === undefined) {
            throw new Error(`The playground doesn't include TypeScript's ${file.slice(LIB.length)}.`);
          }
          lib = ts.createSourceFile(file, libText, options);
          parsedLibs.set(file, lib);
        }
        return lib;
      },
      getDefaultLibLocation: () => LIB,
      getDefaultLibFileName: (options) => LIB + ts.getDefaultLibFileName(options),
      getCurrentDirectory: () => "/",
      getCanonicalFileName: (file) => file,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => "\n",
      writeFile: () => {},
    };

    const program = ts.createProgram([DATA_GEN], COMPILER_OPTIONS, host);

    // Generate before anything else asks about types: TypeScript orders a union's members by when
    // it first resolved them, so checking for errors first could change the generated code.
    const {content, warnings} = generateSource({core, program, inputPath: DATA_GEN, source: dataGen});
    const inlineImports = splitOutput(content)?.generators.matchAll(/import\("\.\/types"\)\.(\w+)/g) ?? [];
    return {
      content,
      warnings,
      errors: listErrors(program),
      notImported: listNotImported(program),
      namedByImport: [...new Set(Array.from(inlineImports, ([, name]) => name!))],
    };
  };
}

function listErrors(program: ts.Program): string[] {
  const diagnostics: ts.Diagnostic[] = [];
  const types = program.getSourceFile(TYPES);
  if (types) {
    diagnostics.push(...program.getSyntacticDiagnostics(types), ...program.getSemanticDiagnostics(types));
  }
  // Only syntax here. This file may use names that gen-gen is about to write, and Faker, which the
  // playground doesn't install.
  diagnostics.push(...program.getSyntacticDiagnostics(program.getSourceFile(DATA_GEN)));

  return diagnostics.map((diagnostic) => {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
    if (!diagnostic.file) {
      return message;
    }
    const {line, character} = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
    return `${diagnostic.file.fileName.slice(1)}:${line + 1}:${character + 1} ${message}`;
  });
}

function listNotImported(program: ts.Program): string[] {
  const checker = program.getTypeChecker();
  const types = program.getSourceFile(TYPES);
  const module = types && checker.getSymbolAtLocation(types);
  if (!module) {
    return [];
  }

  const imported = new Set<string>();
  for (const statement of program.getSourceFile(DATA_GEN)?.statements ?? []) {
    const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : undefined;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        imported.add((element.propertyName ?? element.name).text);
      }
    }
  }

  return checker
    .getExportsOfModule(module)
    .filter((symbol) => {
      const declarations = symbol.declarations ?? [];
      return (
        !imported.has(symbol.name) &&
        declarations.some(
          (declaration) =>
            (ts.isInterfaceDeclaration(declaration) ||
              ts.isTypeAliasDeclaration(declaration) ||
              ts.isClassDeclaration(declaration)) &&
            !declaration.typeParameters?.length,
        ) &&
        !declarations.some((declaration) => hasGenGenIgnoreTag(declaration)) &&
        isGeneratableRootType(checker.getDeclaredTypeOfSymbol(symbol), program)
      );
    })
    .map((symbol) => symbol.name);
}
