import {faker} from "@faker-js/faker";

import {generateUser} from "./data-gen";
import type {User} from "./types";

/** Runs the generated code. A seed always gives the same user, so typing a name changes only the name. */
export function generateDemoUser(name: string, seed: number): User {
  faker.seed(seed);
  return generateUser({name});
}
