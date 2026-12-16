import { expect, test } from 'bun:test';
import { liveEventSchema } from './live-event-schema.ts';

test('it accepts a call that a gate kept from running', () => {
  expect(
    liveEventSchema.parse({
      kind: 'call-ended',
      turnID: 't-1',
      name: 'notes_write',
      outcome: 'gated',
    }),
  ).toStrictEqual({ kind: 'call-ended', turnID: 't-1', name: 'notes_write', outcome: 'gated' });
});
