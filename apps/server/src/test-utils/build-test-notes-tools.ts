import type { Effect, EffectDeclaration } from '@heynixie/policy/rules';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { defineTool } from '@heynixie/tools/definition';
import { z } from 'zod';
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
        defineTool({
          name: 'notes_read',
          description: 'Reads the note you kept last.',
          input: z.strictObject({}),
          output: z.strictObject({ text: z.string() }),
          declaration: buildNotesDeclaration(['read']),
          execution: 'direct',
          run: () => Promise.resolve({ status: 'ok', result: { text: note } }),
        }),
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
