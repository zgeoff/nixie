import { MEMORY_TOOL_SPECS } from '@heynixie/memory';
import { NOTEBOOK_TOOL_SPECS } from '@heynixie/notebook';
import { REMINDER_TOOL_SPECS } from '@heynixie/reminders';
import { SKILLS_TOOL_SPECS } from '@heynixie/skills';
import { TASK_TOOL_SPECS } from '@heynixie/tasks';
import { TIME_TOOL_SPECS } from '@heynixie/time';
import { nixieAssistantEffects, nixieGrants } from '../build-nixie-features.ts';
import type { Effect, RuleCatalog } from './types.ts';

const assistantEffects: Readonly<Record<string, readonly Effect[] | null>> = nixieAssistantEffects;

// Every operation a grant names, with what an assistant's call of it does and the arguments its
// tool takes. An operation no tool declares has arguments null, so a check on it can't be verified.
export const nixieRuleCatalog: RuleCatalog = buildRuleCatalog();

function buildRuleCatalog(): RuleCatalog {
  const specs = [
    ...MEMORY_TOOL_SPECS,
    ...NOTEBOOK_TOOL_SPECS,
    ...REMINDER_TOOL_SPECS,
    ...TASK_TOOL_SPECS,
    ...TIME_TOOL_SPECS,
    ...SKILLS_TOOL_SPECS,
  ];

  const names = new Set<string>([...nixieGrants.owner, ...nixieGrants.assistant]);

  return new Map(
    [...names].map((operation) => {
      const properties = specs.find((spec) => spec.operation === operation)?.inputSchema[
        'properties'
      ];

      const isAssistant = Object.hasOwn(assistantEffects, operation);

      return [
        operation,
        {
          effects: isAssistant ? (assistantEffects[operation] ?? null) : null,
          isAssistant,
          arguments:
            typeof properties === 'object' && properties !== null && !Array.isArray(properties)
              ? new Set(Object.keys(properties))
              : null,
        },
      ];
    }),
  );
}
