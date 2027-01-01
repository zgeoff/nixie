import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { LoopRecord } from '../state/types.ts';
import { pickRequestRecords } from '../turn/pick-request-records.ts';
import { MODEL_WORDED_KINDS, readPayloads } from '../turn/read-payloads.ts';
import type { LoopScope } from '../types.ts';
import { buildReconstruction } from './build-reconstruction.ts';
import { pickReconstructionRecords } from './pick-reconstruction-records.ts';
import type { ReconstructionRead, ReconstructionSource, RecordedRequest } from './types.ts';

// What a request's start keeps in its sealed payload. An older one keeps nothing.
const STARTED_PAYLOAD = z.object({ ownerName: z.string().exactOptional() });

// Opens only the words that the request's records hold, and builds the request from them again.
export async function readReconstruction(
  tx: ReadTx<LoopScope>,
  request: RecordedRequest,
  version: string,
  mayInspect: (sources: readonly ReconstructionSource[]) => Promise<boolean>,
): Promise<ReconstructionRead> {
  const selection = request.started.selection;

  if (selection === undefined) {
    return { kind: 'unavailable' };
  }

  const picked = pickReconstructionRecords(request, selection);
  const split = pickRequestRecords(picked.records);
  const records = [...new Set([...split.shown, ...picked.recent])];
  const sourceRecords = collectSourceRecords(request, records);

  // The request carries at most one summary. Without its sources, leave its words unopened.
  // The ordinary missing-content marker still lets the user read the rest of the request.
  const available =
    sourceRecords === null ? records.filter((record) => record.kind !== 'compacted') : records;

  const sources = [...(sourceRecords ?? available), request.started]
    .filter((record) => record === request.started || MODEL_WORDED_KINDS.has(record.kind))
    .map((record) => buildSource(record));

  if (!(await mayInspect(sources))) {
    return { kind: 'denied' };
  }

  const payloads = await readPayloads(tx, available, MODEL_WORDED_KINDS);
  const opened = await tx.readPayloads([request.started.eventID]);

  const started = opened.get(request.started.eventID);
  const payload = started?.kind === 'present' ? started.payload : {};
  const kept = STARTED_PAYLOAD.safeParse(payload);

  const built = buildReconstruction({
    request,
    selection,
    picked,
    payloads,
    ownerName: kept.data?.ownerName ?? null,
    version,
  });

  return built === null ? { kind: 'unavailable' } : { kind: 'reconstructed', ...built };
}

function collectSourceRecords(
  request: RecordedRequest,
  records: readonly LoopRecord[],
): readonly LoopRecord[] | null {
  const recorded = new Set(records);

  const starts = new Map(
    request.records.flatMap((record) =>
      record.kind === 'request-started' ? [[record.requestID, record] as const] : [],
    ),
  );

  for (const record of recorded) {
    if (record.kind !== 'compacted' || record.requestID === null) {
      continue;
    }

    const started = starts.get(record.requestID);

    if (started?.selection === undefined || started.seq >= record.seq) {
      return null;
    }

    const selected = pickReconstructionRecords({ ...request, started }, started.selection);

    for (const source of [...pickRequestRecords(selected.records).shown, ...selected.recent]) {
      recorded.add(source);
    }
  }

  return [...recorded];
}

function buildSource(record: LoopRecord): ReconstructionSource {
  const action =
    record.kind === 'tool-use-ended' && record.actionID !== undefined
      ? { type: 'kernel.action', id: record.actionID }
      : null;

  return {
    eventID: record.eventID,
    kind: record.kind,
    subject: record.kind === 'input' && !record.wake ? record.source : action,
    fileIDs:
      record.kind === 'renewed'
        ? (record.fileIDs ?? [])
        : [
            ...('files' in record ? (record.files ?? []) : []),
            ...('pictures' in record ? (record.pictures ?? []) : []),
          ].map((file) => file.fileID),
    ...(!('sourceRefs' in record) || record.sourceRefs === undefined
      ? {}
      : { sourceRefs: record.sourceRefs }),
    ...(!('shownItems' in record) || record.shownItems === undefined
      ? {}
      : { shownItems: record.shownItems }),
  };
}
