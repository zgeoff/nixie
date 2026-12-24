import type { ActionResult, Outbox } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ChatKit } from '../types.ts';

// Drops the late news that a stopped send never went, because the assistant reads that in the line of
// the stop. One that may have gone after all still tells it so.
export function makeOutboxGuard(kit: ChatKit): (outbox: Outbox) => Outbox {
  return (outbox) =>
    kit.port(async (tx, notice) => {
      if (!isNeverSent(notice.result)) {
        return outbox(tx.wired, notice);
      }

      const stopped = await tx.db
        .selectFrom('conversation_stopped')
        .select('send_id')
        .where('action_id', '=', notice.actionID)
        .executeTakeFirst();

      return stopped === undefined ? outbox(tx.wired, notice) : { kind: 'delivered' };
    });
}

function isNeverSent(result: ActionResult): boolean {
  return match(result)
    .with(
      { kind: 'sent', outcome: { kind: 'abandoned', by: 'ruling', mayHaveGone: true } },
      () => false,
    )
    .with({ kind: 'sent', outcome: { kind: 'abandoned', by: 'ruling' } }, () => true)
    .otherwise(() => false);
}
