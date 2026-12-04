import type { JSONObject, Log } from '@heynixie/log/records';
import type { SharedProposal } from '@heynixie/proposals';
import type { Kysely } from 'kysely';
import { actionProposedCodec } from './action-proposed-codec';
import { findErasable, toJSONObject } from './find-erasable';
import { readProposedRecords } from './read-proposed-records';
import { toExpectations } from './to-expectations';

// The call that an action proposal asks about, as its record kept it
export interface ActionProposalCall {
  readonly tool: string;
  readonly input: JSONObject;

  // what the action hash covers beyond the input, when the tool set it
  readonly expectWindow?: JSONObject;

  // the ID of the queued action that the proposal holds, or the proposal's own ID, which an approval
  // gives the action it queues
  readonly actionID: string;
}

// Null for a row of another family, and for a call whose input a forget has erased
export async function readActionProposalCall(
  log: Log,
  db: Kysely<unknown>,
  row: SharedProposal,
): Promise<ActionProposalCall | null> {
  if (row.family !== 'action') {
    return null;
  }

  const records = await readProposedRecords({ log }, db, [row]);

  const record = records.get(row.createdSequence);
  const erasable = record === undefined ? null : findErasable(record);

  if (record === undefined || erasable === null) {
    return null;
  }

  const payload = actionProposedCodec.decode(record.payload);
  const expected = toExpectations(payload);

  return {
    tool: payload.tool,
    input: toJSONObject(erasable.input),
    ...(expected.expectWindow === undefined ? {} : { expectWindow: expected.expectWindow }),
    actionID: payload.actionID ?? row.id,
  };
}
