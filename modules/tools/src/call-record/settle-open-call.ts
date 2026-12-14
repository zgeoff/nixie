import type { LogRecord } from '@heynixie/log/records';
import { readOpenProposals } from '@heynixie/proposals';
import { z } from 'zod';
import { buildAskMessage } from '../settle/build-ask-message';
import { buildMessage } from '../settle/build-message';
import { readQueuedResult } from '../settle/read-queued-result';
import type { Settled } from '../settle/types';
import { toolCalledCodec } from '../tool-called-codec';
import type { ToolRun } from '../types';
import { makeCallRecorder } from './make-call-recorder';
import type { ToolCallOptions } from './tool-call-options';
import type { WrittenResult } from './types';

// Stores the result of a call whose tool_called record exists and has no result. It prepares
// nothing, asks the decision point nothing, queues nothing and runs no tool: a stored result is
// the proof that a call finished, so a call with none is looked up and never run again.
export async function settleOpenCall(
  called: LogRecord,
  run: ToolRun,
  options: ToolCallOptions,
): Promise<WrittenResult> {
  const payload = toolCalledCodec.decode(called.payload);
  const actionHash = readActionHash(called);

  const settled =
    actionHash === null
      ? buildUnknownOutcome()
      : await readSettled(payload.tool, actionHash, run, options);

  const recorder = makeCallRecorder(
    { tool: payload.tool, input: {}, toolUseID: payload.toolUseID, callID: payload.callID },
    run,
    options,
    {
      definitions: options.definitions(),
      parent: undefined,
      callKey: payload.callKey,
      priorDecision: called.decision,
    },
  );

  return recorder.writeSettled(called.sequence, settled);
}

const calledFieldsSchema = z.object({ actionHash: z.string().optional() });

// A forget can remove the record's key, and the hash with it: such a call is an unknown outcome.
function readActionHash(called: LogRecord): string | null {
  if (called.erasable.status !== 'readable') {
    return null;
  }

  return calledFieldsSchema.parse(called.erasable.fields).actionHash ?? null;
}

const unknownOutcome =
  'This call was interrupted, and nixie does not know whether it ran. Check before you call.';

function buildUnknownOutcome(): Settled {
  return buildMessage('error', unknownOutcome, { source: 'owner_data' });
}

// The first that fits: an action the queue holds for the hash, an open proposal that asks the
// owner about it, or else an unknown outcome.
async function readSettled(
  tool: string,
  actionHash: string,
  run: ToolRun,
  options: ToolCallOptions,
): Promise<Settled> {
  const earlier = await options.queue.readRepeat({
    taskID: run.thread,
    actionHash,
    stepKeys: run.turnStepKeys ?? [],
  });

  if (earlier !== null) {
    const registered = options.registry.findTool(tool);

    return registered === null
      ? buildMessage('queued', `queued as ${earlier.actionID}`, {
          isError: false,
          actionID: earlier.actionID,
        })
      : readQueuedResult(registered, options.queue, {
          actionID: earlier.actionID,
          timeoutMs: 0,
          isRecovery: true,
        });
  }

  const open = await readOpenProposals(options.log.writer.db, options.log.writer.clock.now());

  const proposal = open.find(
    (row) => row.family === 'action' && row.thread === run.thread && row.actionHash === actionHash,
  );

  return proposal === undefined
    ? buildUnknownOutcome()
    : buildAskMessage(proposal.shortID, options.registry.findTool(tool));
}
