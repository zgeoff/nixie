import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildStartInput } from './build-start-input.ts';

function setupTest() {
  const field = z.object({ description: z.string() });
  const read = z.object({ properties: z.record(z.string(), field) });

  return {
    // The text of one field, as the assistant reads it.
    readText: (input: z.ZodType, name: string) => {
      const schema = z.toJSONSchema(input, { io: 'input' });

      return read.parse(schema).properties[name]?.description;
    },
  };
}

test('it says that the coding agent gets nothing but the brief', () => {
  const ctx = setupTest();
  const input = buildStartInput({ wakeStarted: ['ended'], wakeJoined: ['ended'] });

  expect(ctx.readText(input, 'brief')).toInclude('It gets nothing else from you');
});

test('it says who chose the machines, and where the assistant reads them', () => {
  const ctx = setupTest();
  const input = buildStartInput({ wakeStarted: ['ended'], wakeJoined: ['ended'] });

  expect(ctx.readText(input, 'target')).toIncludeMultiple([
    'as daemon/target, such as studio/default',
    'chose the machines you may use',
    'The refusal of any other machine names each one you may use',
  ]);
});

test('it says what each event means, and which ones wake the assistant when it names none', () => {
  const ctx = setupTest();
  const input = buildStartInput({ wakeStarted: ['blocked', 'ended'], wakeJoined: [] });

  expect(ctx.readText(input, 'watch')).toIncludeMultiple([
    'waiting when it needs an answer',
    'idle when it finishes its turn, whoever wrote to it last',
    'gone when it is out of reach',
    'progress, blocked and decision for its notes',
    'ended, whose last reply otherwise waits for your next turn',
    'An answer to coding_message wakes you whichever events you name',
    '["blocked","ended"] for a new session, and [] for one you join',
  ]);
});
