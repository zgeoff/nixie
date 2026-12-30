import type { InputOf } from '@heynixie/contract';
import { parseAgentSelection } from './parse-agent-selection.ts';
import { parseToolNames } from './parse-tool-names.ts';
import type { AgentValues } from './types.ts';

export function buildCreateInput(values: AgentValues): InputOf<'agents.create'> {
  const model = values.model.trim();
  const tools = parseToolNames(values.tools);

  const selection = {
    ...(values.accounts === undefined ? {} : { accounts: parseAgentSelection(values.accounts) }),
    ...(values.skills === undefined ? {} : { skills: parseAgentSelection(values.skills) }),
    ...(values.places === undefined ? {} : { places: parseAgentSelection(values.places) }),
  };

  return {
    name: values.name.trim(),
    ...(values.persona.trim() === '' ? {} : { persona: values.persona }),
    ...(values.instructions.trim() === '' ? {} : { instructions: values.instructions }),
    ...(model === '' ? {} : { model }),
    ...(values.memory ? { memory: true } : {}),
    ...(tools.length === 0 ? {} : { tools }),
    ...selection,
  };
}
