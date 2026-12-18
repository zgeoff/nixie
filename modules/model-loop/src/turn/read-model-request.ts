import type { ModelRequest } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import { SILENT_END_TOOL } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import type { RequestPlan } from './build-model-request.ts';
import { buildModelRequest, collectRecent } from './build-model-request.ts';
import { pickRequestRecords } from './pick-request-records.ts';
import { MODEL_WORDED_KINDS, readPayloads } from './read-payloads.ts';
import type { OpenedPayloads, StepRun } from './types.ts';

export async function readModelRequest(run: StepRun): Promise<ModelRequest> {
  const plan: RequestPlan = {
    threadID: run.thread.threadID,
    system: run.thread.system ?? run.runtime.system,
    tools: [
      ...(await run.surface.specs()),
      ...(run.thread.canEndSilently === true ? [SILENT_END_TOOL] : []),
    ],
    settings: run.runtime.settings,
    timeZone: run.runtime.timeZone,
    ownerName: run.runtime.ownerName,
  };

  const payloads = await run.ctx.read((tx) => readRequestPayloads(tx, run.records, plan));

  return buildModelRequest(run.records, payloads, plan);
}

const RECENT_PAGE = 50;

// Opens only the payloads the request can use. The messages before a compaction open newest first,
// a page at a time, until the request's recent budget is used up.
export async function readRequestPayloads(
  tx: ReadTx<LoopScope>,
  records: readonly LoopRecord[],
  plan: RequestPlan,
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
    count < recent.length && !collectRecent(recent.slice(-count), payloads, plan).isCut;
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
