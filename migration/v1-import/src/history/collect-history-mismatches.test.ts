import { expect, test } from 'bun:test';
import { collectHistoryMismatches } from './collect-history-mismatches.ts';

function setupTest(storedAttachmentIDs: readonly string[]) {
  const record = {
    eventID: 'event-2',
    seq: 2,
    atMs: 2000,
    actorID: 'owner-actor',
    kind: 'history.owner_message',
    subject: { type: 'history.thread', id: 'conversation' },
    references: [],
    clear: { v1: { sequence: 2 } },
    content: {
      kind: 'present' as const,
      payload: { fields: { text: 'SYNTH-alpha' } },
      attachments: [],
    },
  };

  const read = {
    envelope: {
      eventID: 'event-2',
      seq: 2,
      atMs: 2000,
      actorID: 'owner-actor',
      kind: 'history.owner_message',
      subject: { type: 'history.thread', id: 'conversation' },
      references: [],
      shortID: null,
      clear: { v1: { sequence: 2 } },
      origin: 'imported' as const,
      payload: { kind: 'present' as const },
      attachments: storedAttachmentIDs.map((attachmentID) => ({ attachmentID, sizeBytes: 4 })),
    },
    payload: { kind: 'present' as const, payload: { fields: { text: 'SYNTH-alpha' } } },
    attachments: [],
  };

  return { checks: [{ record, read }] };
}

test('it finds no mismatch when the store holds exactly what the import wrote', () => {
  const ctx = setupTest([]);

  expect(collectHistoryMismatches(ctx.checks)).toStrictEqual([]);
});

test('it reports an attachment the store holds that the source lacks', () => {
  const ctx = setupTest(['event-2:0']);

  expect(collectHistoryMismatches(ctx.checks)).toStrictEqual([
    {
      what: 'event event-2 (v1 sequence 2)',
      detail: 'the stored attachment list differs from the source',
    },
  ]);
});
