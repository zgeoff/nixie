import { expect, test } from 'bun:test';
import { buildMockEventRecord } from './build-mock-event-record.ts';

test('it builds a native record of a note, with the given fields in place of its own', () => {
  expect(buildMockEventRecord({ atMs: 7, shortID: 'n1x' })).toStrictEqual({
    eventID: 'e-9',
    seq: null,
    atMs: 7,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'notes.note', id: 'n-1' },
    shortID: 'n1x',
    references: [],
    clear: {},
    origin: 'native',
    content: {
      kind: 'present',
      payload: { text: 'oil the hinge' },
      attachments: [],
      keyID: null,
    },
  });
});
