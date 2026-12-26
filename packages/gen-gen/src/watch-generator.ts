import path from "node:path";
import ts from "typescript";

import {COMPILER_OPTIONS, DEFAULT_INPUT, generateDataFile, type GenerateOptions, type GenerateResult} from "./generator.js";

export interface WatchGenerator {
  generate(options: GenerateOptions): Promise<GenerateResult>;
  /** What the last run read, and the imports it couldn't find. Known even if the run failed. */
  files(): string[];
  /** Whether a file's text is no longer what the last run read or wrote. */
  outdated(file: string): boolean;
}

/**
 * Generates again and again. Every run reads the files from disk, so nothing has to say which ones
 * changed, but only parses those whose text is new.
 */
export function createWatchGenerator(input = DEFAULT_INPUT, cwd = process.cwd()): WatchGenerator {
  const inputPath = path.resolve(cwd, input);
  const parsed = new Map<string, ts.SourceFile>();
  /** Each file's text, or `undefined` if it doesn't exist. */
  let seen = new Map<string, string | undefined>([[inputPath, undefined]]);

  const disk = ts.createCompilerHost(COMPILER_OPTIONS);
  const libraries = path.dirname(ts.getDefaultLibFilePath(COMPILER_OPTIONS));
  const isProjectSource = (file: string): boolean =>
    /\.[cm]?[jt]sx?$/.test(file) && !/[\\/]node_modules[\\/]/.test(file) && path.dirname(file) !== libraries;

  const host: ts.CompilerHost = {
    ...disk,
    getCurrentDirectory: () => cwd,
    fileExists(file) {
      const exists = disk.fileExists(file);
      if (!exists) {
        seen.set(path.resolve(file), undefined);
      }
      return exists;
    },
    getSourceFile(file, languageVersionOrOptions) {
      const text = disk.readFile(file);
      seen.set(path.resolve(file), text);
      if (text === undefined) {
        return undefined;
      }

      const previous = parsed.get(file);
      if (previous?.text === text) {
        return previous;
      }
      const sourceFile = ts.createSourceFile(file, text, languageVersionOrOptions);
      parsed.set(file, sourceFile);
      return sourceFile;
    },
  };

  const files = (): string[] => [...seen.keys()].filter(isProjectSource);

  return {
    files,
    outdated: (file) => disk.readFile(file) !== seen.get(file),
    async generate(options) {
      const result = await generateDataFile({
        ...options,
        languageService: {
          getProgram() {
            seen = new Map([[inputPath, undefined]]);
            // Not given the last program: TypeScript would reuse its imports, even for files that
            // have been created or deleted since.
            return ts.createProgram([inputPath], COMPILER_OPTIONS, host);
          },
        },
      });
      if (result.changed) {
        seen.set(result.inputPath, result.content);
      }
      return {...result, watchedFiles: files()};
    },
  };
}
