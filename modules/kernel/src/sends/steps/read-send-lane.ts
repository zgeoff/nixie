import { toTagged } from '@zgeoff/std';
import { readRuledContacts } from '../../act/read-ruled-contacts.ts';
import type { KernelReadTx } from '../../kernel-parts.ts';
import type { ActionID, AnyOperation } from '../../types.ts';
import type { LaneUse } from '../decide/collect-starts.ts';
import { resolveLane } from '../resolve-lane.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readSendIntent } from './read-send-intent.ts';

// The lane a send takes a place in: the one its operation names, or else that of the first place its
// latest ruling let it contact.
export async function readSendLane(
  ktx: KernelReadTx,
  deps: Pick<SendsDeps, 'context'>,
  row: SendRow,
  send: AnyOperation['send'],
): Promise<LaneUse> {
  const log = deps.context.log;
  const intent = send?.lane === undefined ? null : await readSendIntent(ktx.tx, log, row, send);
  const feature = row.operation.slice(0, row.operation.indexOf('.'));
  const readable = intent?.kind === 'present' ? intent : null;

  const contacts = await readRuledContacts(ktx, log, toTagged<ActionID>(row.action_id));

  const first = contacts === null || contacts === 'any' ? undefined : contacts[0];

  return resolveLane(send, feature, readable, first?.origin ?? null);
}
