import { expect, test } from 'bun:test';
import { pickStartingDefinitions } from './pick-starting-definitions.ts';

test('it offers the silent end to a thread with no tool for work, whoever writes to it', () => {
  const starting = pickStartingDefinitions({ system: 'You tend a garden.', loaded: [] });

  expect(starting.tools).toStrictEqual([
    {
      name: 'turn_end_silently',
      description:
        'Ends this turn without sending more text. Call it last. You can use it even after a direct message. It leaves earlier replies, waits and approvals alone.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
  ]);
});
