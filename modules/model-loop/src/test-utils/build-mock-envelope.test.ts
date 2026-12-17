import { expect, test } from 'bun:test';
import { buildMockEnvelope } from './build-mock-envelope.ts';

test('it builds the settlement envelope of a hold, with the fields the test replaces', () => {
  expect(buildMockEnvelope({ open: { verdict: 'reject' } })).toStrictEqual({
    eventID: 'event-1',
    seq: 1,
    atMs: 1000,
    actorID: 'owner-1',
    kind: 'core.settled',
    subject: { type: 'hold', id: 'hold-1' },
    references: [],
    open: { verdict: 'reject' },
    origin: 'native',
    payload: { kind: 'present' },
    attachments: [],
  });
});
