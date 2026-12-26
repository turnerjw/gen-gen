import {expect, test} from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {generateDataFile} from "../src/generator";

test("a type that contains itself through arrays alone ends in an empty array", async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "gen-gen-recursive-"));
  try {
    await fs.writeFile(
      path.join(cwd, "types.ts"),
      "export type Json = string | Json[];\nexport interface Doc { body: Json }\n",
    );
    await fs.writeFile(path.join(cwd, "data-gen.ts"), 'import type {Doc} from "./types";\n');
    const {content} = await generateDataFile({cwd, write: false});
    expect(content).toContain(
      "body: faker.helpers.arrayElement([faker.word.noun(), Array.from({ length: faker.number.int({ min: 1, max: 3 }) }, () => faker.helpers.arrayElement([faker.word.noun(), []]))]),",
    );
  } finally {
    await fs.rm(cwd, {recursive: true, force: true});
  }
});
