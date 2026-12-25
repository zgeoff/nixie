import type { ReadTx } from '@heynixie/kernel';
import type { TaskTool, TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickGivenTools } from '../choice/pick-given-tools.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskParts } from '../types.ts';
import type { SettingRefusal } from './setting-refusal.ts';

interface NamedSettings {
  readonly definition: TaskDefinition;
  readonly isOngoing: boolean;
  readonly tools: readonly TaskTool[];
}

// Why a task that starts later or goes on has to name more, or null. The user answers for such a task
// once, before it works, so it says which tools it has and where each one that sends may send.
export async function readNamingRefusal(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  named: NamedSettings,
): Promise<SettingRefusal | null> {
  const definition = named.definition;

  if (!named.isOngoing && definition.startsOn === null) {
    return null;
  }

  if (definition.actions === null) {
    return { kind: 'tools-not-named', tools: named.tools.map((tool) => tool.name) };
  }

  const kindsNamed = new Set(definition.places.map((place) => place.split(' ', 1)[0]));

  const missing = [];

  for (const tool of pickGivenTools(named.tools, pickActionNames(definition))) {
    const kinds = await parts.options.readPlaceKinds?.(tx.wired, tool.operation);

    if (kinds !== undefined && kinds !== null && !kinds.some((kind) => kindsNamed.has(kind))) {
      missing.push({ tool: tool.name, kinds: [...kinds] });
    }
  }

  return missing.length === 0 ? null : { kind: 'places-not-named', tools: missing };
}
