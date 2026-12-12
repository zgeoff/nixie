import type { RuleSource } from '@heynixie/policy/rules';
import type { ToolRun } from '@heynixie/tools/definition';

// The sources a rule reads for a write: what the step saw, and where the cited events came from.
export function collectWriteSources(run: ToolRun, cited: readonly RuleSource[]): RuleSource[] {
  return [...new Set([...(run.session?.policy?.sources ?? []), ...cited])].toSorted();
}
