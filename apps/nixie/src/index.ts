export {
  buildNixieFeatures,
  NIXIE_TASK_OPERATIONS,
  NIXIE_TASK_TOOL_NAMES,
  nixieGrants,
  nixieAssistantEffects,
  type NixieFeatures,
  type NixieGrant,
  type NixieOperations,
} from './build-nixie-features.ts';

export { buildNixiePolicy, pickNixieDecision } from './rules/build-nixie-policy.ts';
export { isPatternMatch } from './rules/is-pattern-match.ts';
export { parseRuleFiles } from './rules/parse-rule-files.ts';
// oxlint-disable-next-line nixie/no-v1-names -- the rules-file reader's export; it goes with that reader
export { V1_TOOL_NAMES, type V1ToolNames } from './rules/v1-tool-names.ts';
export { createNixieAPI, type NixieAPIOptions } from './api/create-nixie-api.ts';
export { installNixie } from './install-nixie.ts';
export { nixieActorRoles } from './nixie-actor-roles.ts';
export type { NixieConfig, NixieDeps, NixieInstallDeps } from './nixie-config.ts';
export { openNixieKeyRing, type OpenedKeyRing } from './open-nixie-key-ring.ts';

export {
  startNixie,
  type NixieClient,
  type NixieRunning,
  type NixieStarted,
} from './start-nixie.ts';
