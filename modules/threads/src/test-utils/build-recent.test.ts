import { expect, test } from 'bun:test';
import { z } from 'zod';
import { typeKey } from '../messages/type-key.ts';
import { threads } from '../threads.ts';
import { buildRecent } from './build-recent.ts';

test('it builds a recent match that carries its value and its type', () => {
  const note = threads.messages.type({ value: z.object({ about: z.string() }) });

  expect(buildRecent(note, { about: 'the peas' })).toStrictEqual({
    atMs: 0,
    type: 'garden.note',
    value: { about: 'the peas' },
    copies: [],
    [typeKey]: note,
  });
});
