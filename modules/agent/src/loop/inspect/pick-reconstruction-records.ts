import type { LoopRecord } from '../state/types.ts';
import { collectCompactionRecords } from '../turn/collect-compaction-records.ts';
import { dropOmittedTurns } from '../turn/drop-omitted-turns.ts';
import { findOpened } from '../turn/find-opened.ts';
import { pickCurrentTranscript } from '../turn/pick-current-transcript.ts';
import type { RecordedRequest } from './types.ts';

export interface ReconstructionRecords {
  readonly records: readonly LoopRecord[];

  // The messages from before a summary that the request kept. Only these have their words read, so no
  // other one of them shows.
  readonly recent: readonly LoopRecord[];
}

// The records that the request was built from, and which messages from before a summary it kept: none
// when nixie didn't record which.
export function pickReconstructionRecords(request: RecordedRequest): ReconstructionRecords {
  const started = request.started;
  const selection = started.selection;
  const upToSeq = selection?.seenSeq ?? started.seq - 1;
  const seen = pickCurrentTranscript(request.records.filter((record) => record.seq <= upToSeq));

  const read =
    started.purpose === 'compaction' ? collectCompactionRecords(seen, started.turnID) : seen;

  const records = dropOmittedTurns(read);

  if (selection === undefined) {
    const opened = findOpened(records);

    return { records: opened === undefined ? [] : [opened], recent: [] };
  }

  const openingIndex = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[openingIndex];

  if (opening?.kind !== 'compacted') {
    return { records, recent: [] };
  }

  const fromSeq = selection?.recentFromSeq ?? opening.seq;

  const recent = records
    .slice(0, openingIndex)
    .filter((record) => record.seq >= fromSeq && isRecent(record, opening.turnID));

  return { records, recent };
}

// Whether a request could show the record as a recent message from before a summary.
function isRecent(record: LoopRecord, compactedTurnID: string | null): boolean {
  if (record.kind !== 'input' && record.kind !== 'message') {
    return false;
  }

  return compactedTurnID === null || record.turnID !== compactedTurnID;
}
