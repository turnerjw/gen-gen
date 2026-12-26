/**
 * What `@trnr/kubb-plugin-gen-gen` needs from gen-gen. Not public API: only that plugin should
 * import it. A breaking change here needs a minor release, because the plugin accepts any patch.
 */
export {runCore} from "./core.js";
export type {CoreHost, MembersDescription, Rule, Shape, TypeDescription} from "./core.js";
export type {FakerStrategyContext, FakerStrategyResult} from "./generator.js";
