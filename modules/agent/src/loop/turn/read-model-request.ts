import type { ReadTx } from '@heynixie/kernel';
import { foldCatalog } from '../../surfaces/list/fold-catalog.ts';
import type { ModelRequest } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import type { RequestLayout, RequestPlan } from './build-model-request.ts';
import { buildModelRequest, collectRecent } from './build-model-request.ts';
import { findOpened } from './find-opened.ts';
import { pickDefinitions } from './pick-definitions.ts';
import { pickRequestRecords } from './pick-request-records.ts';
import { MODEL_WORDED_KINDS, readPayloads } from './read-payloads.ts';
import { readRequestFiles } from './read-request-files.ts';
import type { OpenedPayloads, StepRun } from './types.ts';

export interface BuiltRequest {
  readonly request: ModelRequest;
}

// The thread's next request, or null when the transcript's opening would not open, since nothing else
// holds the prompt and tools it began with.
export async function readModelRequest(
  run: StepRun,
  compaction?: RequestPlan['compaction'],
): Promise<BuiltRequest | null> {
  const layout: RequestLayout = {
    threadID: run.thread.threadID,
    settings: run.runtime.settings,
    ownerName: run.runtime.ownerName,
  };

  const payloads = await run.ctx.read((tx) => readRequestPayloads(tx, run.records, layout));

  const opened = findOpened(run.records);
  const definitions = opened === undefined ? null : pickDefinitions(payloads.get(opened.eventID));

  if (opened === undefined || definitions === null) {
    return null;
  }

  const read = await readRequestFiles(run, payloads);

  // A file's name takes room, so the names decide with the words which recent messages fit.
  const sent: RequestLayout = read === null ? layout : { ...layout, files: read.files };

  return {
    request: buildModelRequest(run.records, payloads, {
      ...sent,
      ...(compaction === undefined ? {} : { compaction }),
      system: definitions.system,
      tools: definitions.tools.map((tool) => foldCatalog(tool)),
      zone: opened.zone,
      ...(read === null ? {} : { notices: read.notices }),
    }),
  };
}

const RECENT_PAGE = 50;

// Opens only the payloads the request can use. The messages before a compaction open newest first,
// a page at a time, until the request's recent budget is used up. Each page is as long as all before
// it, because each look at the budget words every message again.
export async function readRequestPayloads(
  tx: ReadTx<LoopScope>,
  records: readonly LoopRecord[],
  layout: RequestLayout,
): Promise<OpenedPayloads> {
  const picked = pickRequestRecords(records);
  const recent = picked.recent;

  const first = await readPayloads(
    tx,
    [...picked.shown, ...recent.slice(-RECENT_PAGE)],
    MODEL_WORDED_KINDS,
  );

  const payloads = new Map(first);

  for (
    let count = RECENT_PAGE;
    count < recent.length && !collectRecent(recent.slice(-count), payloads, layout).isCut;
    count *= 2
  ) {
    const page = await readPayloads(tx, recent.slice(-count * 2, -count), MODEL_WORDED_KINDS);

    for (const [eventID, opened] of page) {
      payloads.set(eventID, opened);
    }
  }

  return payloads;
}
