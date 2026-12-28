import { buildSearchTurn } from './build-search-turn.ts';
import type { JourneyTurn } from './write-journey-model.ts';

// The assistant asks for a mandate, which always waits for you. A rule for each effect makes its card taller.
export function buildMandateTurns(effects: readonly string[], until: string): JourneyTurn[] {
  return [
    buildSearchTurn(['rules_propose_mandate']),
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_mandate',
          name: 'rules_propose_mandate',
          input: {
            title: 'Notes today',
            rules: effects.map((effect) => ({ ruling: 'allow', effects: [effect] })),
            until,
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'It waits for you.' }], stopReason: 'end_turn' }),
  ];
}
