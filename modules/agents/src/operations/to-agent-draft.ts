import type { CreateInput } from '../schema/constants.ts';
import type { AgentDraft } from './types.ts';

export function toAgentDraft(input: CreateInput): AgentDraft {
  return {
    name: input.name,
    persona: input.persona ?? null,
    instructions: input.instructions ?? null,
    model: input.model ?? null,
    memory: input.memory,
    tools: input.tools,
    accounts: input.accounts,
    skills: input.skills,
    places: input.places,
  };
}
