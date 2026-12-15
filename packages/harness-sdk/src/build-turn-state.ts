import { MODEL } from './constants.ts';
import type { TurnState } from './types.ts';

export function buildTurnState(): TurnState {
  return {
    reply: '',
    outcome: 'pending',
    reason: '',
    evidence: {
      requestedModel: MODEL,
      initModel: '',
      apiKeySource: '',
      visibleTools: [],
      mcpServers: [],
      skills: [],
      plugins: [],
      toolUses: [],
      responseModels: [],
      usageModels: [],
      denied: [],
    },
  };
}
