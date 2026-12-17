import { SILENT_END_TOOL } from '../constants.ts';
import type { ModelRequest } from '../types.ts';
import { buildModelRequest } from './build-model-request.ts';
import { readPayloads } from './read-payloads.ts';
import type { StepRun } from './types.ts';

export function readModelRequest(run: StepRun): ModelRequest {
  const payloads = run.ctx.transaction((tx) => readPayloads(tx, run.records));

  return buildModelRequest(run.records, payloads, {
    threadID: run.thread.threadID,
    system: run.thread.system ?? run.runtime.system,
    tools: [
      ...(run.thread.tools ?? run.runtime.tools).map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
      ...(run.thread.canEndSilently === true ? [SILENT_END_TOOL] : []),
    ],
    settings: run.runtime.settings,
  });
}
