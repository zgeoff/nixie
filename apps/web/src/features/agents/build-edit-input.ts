import type { InputOf } from '@heynixie/contract';
import { parseAgentSelection } from './parse-agent-selection.ts';
import { parseToolNames } from './parse-tool-names.ts';
import type { AgentSettings, AgentValues } from './types.ts';

export function buildEditInput(
  agentID: string,
  name: string,
  settings: AgentSettings,
  values: AgentValues,
): InputOf<'agents.edit'> | null {
  const nextName = values.name.trim();
  const model = values.model.trim() || null;
  const tools = parseToolNames(values.tools);

  const held = new Set(settings.tools);

  const isSameTools = tools.length === held.size && tools.every((tool) => held.has(tool));
  const accounts = pickSelectionChange(settings.accounts, values.accounts);
  const skills = pickSelectionChange(settings.skills, values.skills);
  const places = pickSelectionChange(settings.places, values.places);

  const changes = {
    ...(nextName === name ? {} : { name: nextName }),
    ...(model === settings.model ? {} : { model }),
    ...(values.memory === settings.memory ? {} : { memory: values.memory }),
    ...(isSameTools ? {} : { tools }),
    ...(accounts === undefined ? {} : { accounts }),
    ...(skills === undefined ? {} : { skills }),
    ...(places === undefined ? {} : { places }),
  };

  return Object.keys(changes).length === 0 ? null : { agentID, ...changes };
}

function pickSelectionChange(
  before: readonly string[] | undefined,
  text: string | undefined,
): readonly string[] | undefined {
  if (text === undefined) {
    return undefined;
  }

  const next = parseAgentSelection(text);

  const held = new Set(before);

  const isSame =
    before !== undefined && next.length === held.size && next.every((name) => held.has(name));

  return isSame ? undefined : next;
}
