import type { ReadTx } from '@heynixie/kernel';
import type { ModelRequest } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import type { RequestLayout } from './build-model-request.ts';
import { buildModelRequest, collectRecent } from './build-model-request.ts';
import { findOpened } from './find-opened.ts';
import { pickDefinitions } from './pick-definitions.ts';
import { pickRequestRecords } from './pick-request-records.ts';
import { MODEL_WORDED_KINDS, readPayloads } from './read-payloads.ts';
import type { OpenedPayloads, StepRun } from './types.ts';

// The thread's next request, or null when the transcript's opening would not open, since nothing else
// holds the prompt and tools it began with.
export async function readModelRequest(run: StepRun): Promise<ModelRequest | null> {
  const layout: RequestLayout = {
    threadID: run.thread.threadID,
    settings: run.runtime.settings,
    timeZone: run.runtime.timeZone,
    ownerName: run.runtime.ownerName,
  };

  const payloads = await run.ctx.read((tx) => readRequestPayloads(tx, run.records, layout));

  const opened = findOpened(run.records);

  // A turn that an earlier version of nixie began goes on with no opening.
  const definitions =
    opened === undefined
      ? await run.readDefinitions()
      : pickDefinitions(payloads.get(opened.eventID));

  return definitions === null
    ? null
    : buildModelRequest(run.records, payloads, { ...layout, ...definitions });
}

const RECENT_PAGE = 50;

// Opens only the payloads the request can use. The messages before a compaction open newest first,
// a page at a time, until the request's recent budget is used up.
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
    count += RECENT_PAGE
  ) {
    const page = await readPayloads(
      tx,
      recent.slice(-count - RECENT_PAGE, -count),
      MODEL_WORDED_KINDS,
    );

    for (const [eventID, opened] of page) {
      payloads.set(eventID, opened);
    }
  }

  return payloads;
}
