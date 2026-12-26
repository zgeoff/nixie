import type { EventRecord } from '../log/write-event-record.ts';

// A native record of one note, with no short ID, reference, clear field or attachment.
export function buildMockEventRecord(fields: Partial<EventRecord> = {}): EventRecord {
  return {
    eventID: 'e-9',
    seq: null,
    atMs: 5000,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'notes.note', id: 'n-1' },
    shortID: null,
    references: [],
    clear: {},
    origin: 'native',
    content: {
      kind: 'present',
      payload: { text: 'oil the hinge' },
      attachments: [],
      keyID: null,
    },
    ...fields,
  };
}
