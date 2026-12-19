import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import type { PromptID, PromptOverride } from '../types.ts';
import { checkPromptOverride } from './check-prompt-override.ts';
import { RETIRED_NAMES } from './constants.ts';
import { promptRegistry } from './prompt-registry.ts';

// The problems of an override as input issues: a part the prompt lacks, then each path a part or
// the template reads that the prompt does not accept.
export function collectOverrideIssues(
  id: PromptID,
  override: PromptOverride,
): readonly InvalidInput[] {
  const partNames = Object.keys(promptRegistry[id].parts);

  const unknown = Object.keys(override.parts)
    .filter((part) => !partNames.includes(part))
    .map((part) =>
      invalid(
        ['parts', part],
        RETIRED_NAMES[part] ??
          `the ${id} prompt has no such part; its parts are ${partNames.join(', ')}`,
      ),
    );

  if (unknown.length > 0) {
    return unknown;
  }

  return checkPromptOverride(id, override).map((problem) => {
    const path = problem.part === null ? ['template'] : ['parts', problem.part];

    return invalid(path, problem.reason);
  });
}
