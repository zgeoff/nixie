import type { ModelRequest } from '@heynixie/agent';
import { SILENT_END_TOOL } from '../constants.ts';
import { buildModelRequest } from './build-model-request.ts';
import { MODEL_WORDED_KINDS, readPayloads } from './read-payloads.ts';
import type { StepRun } from './types.ts';

export async function readModelRequest(run: StepRun): Promise<ModelRequest> {
  const payloads = await run.ctx.read((tx) => readPayloads(tx, run.records, MODEL_WORDED_KINDS));

  return buildModelRequest(run.records, payloads, {
    threadID: run.thread.threadID,
    system: run.thread.system ?? run.runtime.system,
    tools: [
      ...run.surface.specs(),
      ...(run.thread.canEndSilently === true ? [SILENT_END_TOOL] : []),
    ],
    settings: run.runtime.settings,
    timeZone: run.runtime.timeZone,
    ownerName: run.runtime.ownerName,
  });
}
