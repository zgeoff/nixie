import { expect, test } from 'bun:test';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { readEnvelope, readPayloadOf } from '../log/read-envelope.ts';
import { writeEventRecord } from '../log/write-event-record.ts';
import { buildMockEventRecord } from './build-mock-event-record.ts';
import { seedAttachments } from './seed-attachments.ts';

test('it gives an event attachments that its envelope lists, and its payload still opens', async () => {
  const store = await createTestStore([EVENTS_OWNER]);

  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const attachments = [{ attachmentID: 'a-1', sizeBytes: 3 }];

  await store.withWriteTransaction((tx) =>
    writeEventRecord(
      tx,
      { keyRing, ids: { uuid: () => crypto.randomUUID() } },
      buildMockEventRecord({ eventID: 'e-1', payload: { text: 'x' } }),
    ),
  );

  await seedAttachments(store, keyRing, 'e-1', attachments);

  const read = await store.withReadTransaction(async (tx) => ({
    envelope: await readEnvelope(tx, 'e-1'),
    payload: await readPayloadOf(tx, keyRing, 'e-1'),
  }));

  expect(read).toStrictEqual({
    envelope: expect.objectContaining({ attachments }),
    payload: { kind: 'present', payload: { text: 'x' } },
  });
});
