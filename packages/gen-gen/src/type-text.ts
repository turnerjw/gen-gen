import ts from "typescript";

/**
 * What TypeScript uses to choose the specifier of an import it adds to a declaration file. None of
 * it is public API, so `type-imports.test.ts` checks it.
 */
interface SpecifierProgram extends ts.Program {
  fileExists(file: string): boolean;
  getFileIncludeReasons(): ReadonlyMap<string, readonly {file?: string; index?: number}[]>;
}

interface SpecifierChecker {
  typeToTypeNode(
    type: ts.Type,
    enclosing: ts.Node,
    flags: ts.NodeBuilderFlags,
    internalFlags: undefined,
    tracker: {trackSymbol(): boolean; moduleResolverHost: SpecifierProgram},
  ): ts.TypeNode | undefined;
}

type FileWithImports = ts.SourceFile & {path: string; imports: readonly ts.Node[]};

const IMPORT = /import\("(.*?)"\)/g;

/**
 * Returns a function that writes types as `sourceFile` can name them. `typeToString` alone names
 * those the file doesn't import by full path, such as `import("/Users/me/project/types").Status`.
 * This writes what an import would say: `import("./types").Status`, or a package's name.
 */
export function createTypeText(program: ts.Program, sourceFile: ts.SourceFile): (type: ts.Type) => string {
  const checker = program.getTypeChecker();
  const printer = ts.createPrinter({removeComments: true});
  let host: SpecifierProgram | undefined;

  return (type) => {
    const text = checker.typeToString(type, sourceFile, ts.TypeFormatFlags.NoTruncation);
    if (!text.includes('import("')) {
      return text;
    }
    host ??= createSpecifierHost(program as SpecifierProgram, sourceFile as FileWithImports);
    const node = (checker as unknown as SpecifierChecker).typeToTypeNode(
      type,
      // Not the file itself: TypeScript would answer with parts it remembers from `typeToString`.
      sourceFile.endOfFileToken,
      ts.NodeBuilderFlags.NoTruncation | ts.NodeBuilderFlags.IgnoreErrors,
      undefined,
      {trackSymbol: () => false, moduleResolverHost: host},
    );
    return node ? keepIndex(printer.printNode(ts.EmitHint.Unspecified, node, sourceFile), text, host) : text;
  };
}

function createSpecifierHost(program: SpecifierProgram, sourceFile: FileWithImports): SpecifierProgram {
  // TypeScript prefers a specifier the file already has. The generated part may still have full paths
  // from an older version, so only the user's own imports count.
  const isUsable = ({file, index}: {file?: string; index?: number}): boolean => {
    const specifier = file === sourceFile.path && index !== undefined ? sourceFile.imports[index] : undefined;
    return (
      specifier !== undefined &&
      ts.isStringLiteral(specifier) &&
      ts.isImportDeclaration(specifier.parent) &&
      (specifier.text.startsWith(".") || !ts.isExternalModuleNameRelative(specifier.text))
    );
  };
  const reasons = new Map(
    Array.from(program.getFileIncludeReasons(), ([file, all]) => [file, all.filter(isUsable)] as const),
  );
  return {
    ...program,
    getFileIncludeReasons: () => reasons,
    // Where the command runs would otherwise decide between `../src/a` and package.json's `#a`.
    getCurrentDirectory: () => "/",
  };
}

/**
 * TypeScript shortens `./a/index` to `./a` even if there is an `a.ts`, which `./a` then means. Puts
 * the `/index` back, using the same type with full paths.
 */
function keepIndex(text: string, fullText: string, program: SpecifierProgram): string {
  const fullPaths = Array.from(fullText.matchAll(IMPORT), ([, path]) => path!);
  let position = 0;
  return text.replace(IMPORT, (whole, specifier: string) => {
    const folder = /^(.*)\/index$/.exec(fullPaths[position++] ?? "")?.[1];
    const isShortened =
      folder !== undefined && specifier.startsWith(".") && folder.endsWith(specifier.replace(/^(\.\.?(\/|$))+/, ""));
    return isShortened && [".ts", ".tsx", ".d.ts"].some((extension) => program.fileExists(folder + extension))
      ? `import("${specifier}/index")`
      : whole;
  });
}
