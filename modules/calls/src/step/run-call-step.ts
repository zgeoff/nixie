import type { StepEnd } from '@heynixie/threads';
import { CALL_MESSAGE_TYPES } from '../messages/call-message-types.ts';
import { runReport } from '../report/run-report.ts';
import { readCall } from '../state/read-call.ts';
import { toCallID } from '../state/to-call-id.ts';
import type { CallParts } from '../types.ts';
import { bindCallToolInputs } from './bind-call-tool-inputs.ts';
import { runCarriedCall } from './run-carried-call.ts';
import type { CallStep } from './types.ts';

// One step holds the whole call, and the next one reports it. A step that lets go because nixie stops
// asks to run again at once, which the next start does.
export async function runCallStep(parts: CallParts, step: CallStep): Promise<StepEnd | undefined> {
  const unread = await step.unread();

  const call = await step.commit(async (tx) => {
    const row = await readCall(tx, toCallID(step.thread.id));

    if (row !== null && row.state !== 'ended') {
      await tx.take(unread.filter((message) => CALL_MESSAGE_TYPES.opening.is(message)));
    }

    return row;
  });

  if (call === null || call.state === 'ended') {
    await runReport(parts, step, call);

    return undefined;
  }

  // Nothing of a ring wakes its thread before somebody answers.
  if (call.state === 'ringing') {
    return undefined;
  }

  const inputs = parts.options.liveToolResults?.binding.inputs;
  const callStep = inputs === undefined ? step : bindCallToolInputs(step, inputs);

  try {
    await runCarriedCall(parts, callStep, call);
  } finally {
    for (const input of inputs?.values() ?? []) {
      input.clear(step.thread.id);
    }
  }

  return parts.stopping.aborted ? { nextAtMs: parts.options.clock.now() } : undefined;
}
