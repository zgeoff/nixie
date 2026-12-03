import { erasureStartedCodec } from '@heynixie/log/erasure';
import type { Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';

// Puts the log where a conversation reset leaves it after its start: erasure.started names the
// conversation and nothing has run yet.
export async function seedBegunConversationErasure(log: Log, conversationTaskID: string) {
  await writeRecords(log, [
    {
      kind: erasureStartedCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      payload: erasureStartedCodec.encode({
        erasureID: 'erasure-conversation',
        kind: 'conversation',
        targetID: conversationTaskID,
        shortID: null,
        version: null,
        parentID: null,
        by: 'user',
        capture: {
          keys: { ids: [] },
          cleanupKeys: [],
          sandboxCallIDs: [],
          purges: [],
          sessionCause: { recordSequence: 1 },
          turnInputs: { threads: [], cleaned: true, floor: 1 },
        },
        keyCount: 0,
      }),
    },
  ]);
}
