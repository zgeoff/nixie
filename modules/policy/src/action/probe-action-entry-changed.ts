import type { LogRecord } from '@heynixie/log/records';
import type { ProposalKindHandler, SharedProposal } from '@heynixie/proposals';
import { actionProposedCodec } from './action-proposed-codec';
import type { findErasable } from './find-erasable';
import { toJSONObject } from './find-erasable';
import type { ActionHandlerDeps } from './make-action-proposal-handler';
import { toExpectations } from './to-expectations';

interface ChangedCheck {
  readonly row: SharedProposal;
  readonly record: LogRecord;
  readonly erasable: NonNullable<ReturnType<typeof findErasable>>;
}

// Whether the vault entry the proposal's call names changed since the proposal, which only a tool
// that reads an entry can answer
export async function probeActionEntryChanged(
  deps: ActionHandlerDeps,
  db: Parameters<ProposalKindHandler['readBodies']>[0],
  check: ChangedCheck,
): Promise<boolean> {
  const payload = actionProposedCodec.decode(check.record.payload);

  const changed = await deps.probeEntryChanged?.(db, {
    tool: payload.tool,
    thread: check.row.thread,
    input: toJSONObject(check.erasable.input),
    callSequence: payload.callSequence,
    ...toExpectations(payload),
  });

  return changed ?? false;
}
