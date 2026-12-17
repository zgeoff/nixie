import type { EventLog, ReadTransaction } from '../../core-tier/types.ts';
import type { AnyOperation } from '../../types.ts';
import type { IntentRead, SendRow } from '../types.ts';

type Send = NonNullable<AnyOperation['send']>;

export async function readSendIntent(
  tx: ReadTransaction,
  log: EventLog,
  row: Pick<SendRow, 'committed_event_id'>,
  send: Send,
): Promise<IntentRead> {
  const read = await log.readPayload(tx, row.committed_event_id);

  if (read.kind !== 'present') {
    return { kind: 'erased' };
  }

  const parsed = send.intent.safeParse(read.payload['intent']);

  return parsed.success ? { kind: 'present', value: parsed.data } : { kind: 'unreadable' };
}
