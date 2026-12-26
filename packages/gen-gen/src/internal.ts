/**
 * What `@trnr/kubb-plugin-gen-gen` needs from gen-gen. Not public API: only that plugin should
 * import it. A breaking change here needs a minor release, because the plugin accepts any patch.
 */

import {type CoreHost, type CoreRequest, type CoreResponse, runCore as runModule} from "./core.js";
import {loadCore} from "./core-file.js";

export function runCore(request: CoreRequest, host: CoreHost): CoreResponse {
  return runModule(request, host, loadCore());
}

export type {CoreHost, MembersDescription, Rule, Shape, TypeDescription} from "./core.js";
export type {FakerStrategyContext, FakerStrategyResult} from "./generator.js";
