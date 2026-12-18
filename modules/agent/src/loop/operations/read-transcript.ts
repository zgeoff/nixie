import type { ReadTx } from '@heynixie/kernel';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopRecord } from '../state/types.ts';
import { TRANSCRIPT_WORDED_KINDS, readPayloads } from '../turn/read-payloads.ts';
import type { Opened } from '../turn/types.ts';
import type { LoopScope, TranscriptEntry, TranscriptInput } from '../types.ts';
import { collectPrivateRecords } from './collect-private-records.ts';

const DEFAULT_LIMIT = 200;

// The newest records of a thread's transcript, oldest first. A private word reads as null.
export async function readTranscript(
  tx: ReadTx<LoopScope>,
  input: TranscriptInput,
): Promise<readonly TranscriptEntry[]> {
  const all = await readThreadRecords(tx, input.threadID);

  const records = all.slice(-(input.limit ?? DEFAULT_LIMIT));

  const payloads = await readPayloads(tx, records, TRANSCRIPT_WORDED_KINDS);

  const hidden = collectPrivateRecords(all);

  const copies = await tx.db
    .selectFrom('agent_copies')
    .select(['request_id as requestID', 'file_id as fileID'])
    .where('thread_id', '=', input.threadID)
    .orderBy('at_ms')
    .execute();

  return records.map((record) => {
    const opened = hidden.has(record.eventID) ? undefined : payloads.get(record.eventID);
    const entry = toEntry(record, opened);

    return record.kind === 'request-started' ? addCopies(entry, record, copies) : entry;
  });
}

function toEntry(record: LoopRecord, opened: Opened | undefined): TranscriptEntry {
  const { seq: _seq, eventID, atMs, erased: _erased, kind, ...detail } = record;

  return {
    eventID,
    atMs,
    kind,
    turnID: 'turnID' in record ? record.turnID : null,
    detail,
    text: opened?.kind === 'present' ? JSON.stringify(opened.payload) : null,
  };
}

interface CopyOfRequest {
  readonly requestID: string;
  readonly fileID: string;
}

// The files that hold what left for the model, when nixie keeps copies. files.open opens one.
function addCopies(
  entry: TranscriptEntry,
  record: Pick<CopyOfRequest, 'requestID'>,
  copies: readonly CopyOfRequest[],
): TranscriptEntry {
  const sent = copies.filter((copy) => copy.requestID === record.requestID);

  return sent.length === 0
    ? entry
    : { ...entry, detail: { ...entry.detail, copies: sent.map((copy) => copy.fileID) } };
}
