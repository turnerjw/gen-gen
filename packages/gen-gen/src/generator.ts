import fs from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

import {loadCore} from "./core-file.js";
import {COMPILER_OPTIONS, generateSource} from "./generate-source.js";

export {COMPILER_OPTIONS};
export type {
  FakerOverrideInput,
  FakerStrategyContext,
  FakerStrategyHook,
  FakerStrategyResult,
  GenGenConfigOptions,
  PropertyPolicy,
} from "./generate-source.js";

export interface GenerateOptions {
  input?: string;
  cwd?: string;
  write?: boolean;
  failOnWarn?: boolean;
  /** Supplies the program to read types from, instead of a new one. */
  languageService?: Pick<ts.LanguageService, "getProgram">;
}

export interface GenerateResult {
  inputPath: string;
  changed: boolean;
  content: string;
  watchedFiles: string[];
  warnings: string[];
}

export const DEFAULT_INPUT = "data-gen.ts";

export async function generateDataFile(options: GenerateOptions = {}): Promise<GenerateResult> {
  const cwd = options.cwd ?? process.cwd();
  const inputPath = path.resolve(cwd, options.input ?? DEFAULT_INPUT);
  const write = options.write ?? true;

  const original = await fs.readFile(inputPath, "utf8");
  const program = options.languageService
    ? options.languageService.getProgram()!
    : ts.createProgram([inputPath], COMPILER_OPTIONS);
  const {content: next, warnings} = generateSource({core: loadCore(), program, inputPath, source: original});
  if (options.failOnWarn && warnings.length > 0) {
    throw new Error(buildFailOnWarnMessage(warnings));
  }

  const changed = original !== next;
  if (write && changed) {
    await fs.writeFile(inputPath, next, "utf8");
  }

  return {
    inputPath,
    changed,
    content: next,
    watchedFiles: listWatchedFiles(program),
    warnings,
  };
}

function buildFailOnWarnMessage(warnings: string[]): string {
  return `Generation failed due to warnings:\n${warnings.map((warning) => `- ${warning}`).join("\n")}`;
}

function listWatchedFiles(program: ts.Program): string[] {
  return program
    .getSourceFiles()
    .map((file) => path.resolve(file.fileName))
    .filter((fileName) => !fileName.includes("/node_modules/") && !fileName.endsWith(".d.ts"));
}
