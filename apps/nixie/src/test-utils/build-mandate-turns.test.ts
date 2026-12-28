import { expect, test } from 'bun:test';
import { buildMandateTurns } from './build-mandate-turns.ts';

test('it loads the tool, asks for a mandate with a rule for each effect, then ends the turn', async () => {
  const turns = buildMandateTurns(['notebook.write', 'reminders.set'], '2026-12-16T20:00:00Z');

  const answers = await Promise.all(turns.map((turn) => turn('{}')));

  expect(answers).toStrictEqual([
    {
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_search',
          name: 'tool_search',
          input: { query: 'rules_propose_mandate', limit: 1 },
        },
      ],
      stopReason: 'tool_use',
    },
    {
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_mandate',
          name: 'rules_propose_mandate',
          input: {
            title: 'Notes today',
            rules: [
              { ruling: 'allow', effects: ['notebook.write'] },
              { ruling: 'allow', effects: ['reminders.set'] },
            ],
            until: '2026-12-16T20:00:00Z',
          },
        },
      ],
      stopReason: 'tool_use',
    },
    { blocks: [{ type: 'text', text: 'It waits for you.' }], stopReason: 'end_turn' },
  ]);
});
