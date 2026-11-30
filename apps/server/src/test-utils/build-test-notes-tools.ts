import type { Effect, EffectDeclaration } from '@heynixie/policy/rules';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import type { TestServerTools } from './start-test-server';

export interface TestNotesTools {
  readonly tools: TestServerTools;

  readonly setEffects: (effects: readonly Effect[]) => void;

  readonly getPolicyHash: () => string;
}

export function buildTestNotesTools(note: string): TestNotesTools {
  const declared: { effects: readonly Effect[] } = { effects: ['read'] };

  return {
    tools: {
      definitions: [
        {
          name: 'notes_read',
          description: 'Reads the note you kept last.',
          input: { type: 'object', properties: {}, additionalProperties: false },
          output: {
            type: 'object',
            properties: { text: { type: 'string' } },
            required: ['text'],
            additionalProperties: false,
          },
          declaration: buildNotesDeclaration(['read']),
          execution: 'direct',
          run: () => Promise.resolve({ status: 'ok', result: { text: note } }),
        },
      ],
      decide: readStarterDecisionPoint((tool) =>
        tool === 'notes_read' ? buildNotesDeclaration(declared.effects) : null,
      ),
    },
    setEffects: (effects) => {
      declared.effects = effects;
    },
    getPolicyHash: () => `policy:${declared.effects.join('+')}`,
  };
}

function buildNotesDeclaration(effects: readonly Effect[]): EffectDeclaration {
  return { effects, destinations: [], amount: null, content: [], results: { text: 'owner_data' } };
}
