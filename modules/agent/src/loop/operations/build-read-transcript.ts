import { done } from '@heynixie/kernel';
import type { FeatureKit } from '@heynixie/kernel';
import { z } from 'zod';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopRecord } from '../state/types.ts';
import { isWordedKind } from '../turn/is-worded-kind.ts';
import { pickWords } from '../turn/pick-words.ts';
import { TRANSCRIPT_WORDED_KINDS, readPayloads } from '../turn/read-payloads.ts';
import type { Opened } from '../turn/types.ts';
import type { LoopScope, TranscriptEntry } from '../types.ts';
import { collectPrivateRecords } from './collect-private-records.ts';
import { THREAD_INPUT } from './thread-input.ts';

const DEFAULT_LIMIT = 200;

const TRANSCRIPT_ENTRY = z.strictObject({
  eventID: z.string(),
  atMs: z.int(),
  kind: z.string(),
  turnID: z.string().nullable(),
  detail: z.record(z.string(), z.unknown()),
  text: z.string().nullable(),
});

// The newest records of one thread, with their words, so the owner can see what the assistant
// read, used and answered, and why a turn ended. The assistant reads its transcript only in its
// requests, so words a tool marked private read as null here, whoever asks.
export function buildReadTranscript(kit: FeatureKit<LoopScope>) {
  return kit.operation({
    description: "Reads the newest records of a thread's transcript, oldest first.",
    input: z.strictObject({
      threadID: THREAD_INPUT,
      limit: z.int().min(1, 'set limit to a whole number above 0').optional(),
    }),
    output: z.array(TRANSCRIPT_ENTRY).readonly(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Read the transcript of ${input.threadID}`, fields: [] }),
    apply: async (tx, input) => {
      const all = await readThreadRecords(tx, input.threadID);

      const records = all.slice(-(input.limit ?? DEFAULT_LIMIT));

      const payloads = await readPayloads(tx, records, TRANSCRIPT_WORDED_KINDS);

      const hidden = collectPrivateRecords(all);

      return done(
        records.map((record) => {
          const opened = hidden.has(record.eventID) ? undefined : payloads.get(record.eventID);

          return toEntry(record, opened);
        }),
      );
    },
  });
}

function toEntry(record: LoopRecord, opened: Opened | undefined): TranscriptEntry {
  const eventKind = `agent.${record.kind}`;
  const words = isWordedKind(eventKind) ? pickWords(eventKind, opened) : null;
  const { seq: _seq, eventID, atMs, erased: _erased, kind, ...detail } = record;

  return {
    eventID,
    atMs,
    kind,
    turnID: 'turnID' in record ? record.turnID : null,
    detail,
    text: words === null ? null : JSON.stringify(words),
  };
}
