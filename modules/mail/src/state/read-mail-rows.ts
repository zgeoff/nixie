import type { ReadTx } from '@heynixie/kernel';
import type { MailRow, MailScope, MailState } from '../types.ts';

interface RowsQuery {
  readonly states: readonly MailState[];

  // Only those older than this one, or null to start at the newest.
  readonly before: MailRow | null;
  readonly limit: number;
  readonly sinceMs?: number;
  readonly isUnread?: true;

  // Only those of this connected mailbox.
  readonly mailboxID?: string;
}

export const RECEIVED_STATES: readonly MailState[] = ['received'];
export const SENT_STATES: readonly MailState[] = ['queued', 'sent', 'failed', 'unsure'];

// The mails that nobody forgot, newest first.
export function readMailRows(
  tx: Pick<ReadTx<MailScope>, 'db'>,
  query: RowsQuery,
): Promise<readonly MailRow[]> {
  const before = query.before;
  const mailboxID = query.mailboxID;

  return tx.db
    .selectFrom('mail_mails')
    .selectAll()
    .where('state', 'in', query.states)
    .where('event_id', 'is not', null)
    .where('at_ms', '>=', query.sinceMs ?? 0)
    .$if(mailboxID !== undefined, (rows) => rows.where('mailbox_id', '=', mailboxID ?? ''))
    .$if(query.isUnread === true, (rows) => rows.where('is_unread', '=', 1))
    .$if(before !== null, (rows) =>
      rows.where((eb) =>
        eb.or([
          eb('at_ms', '<', before?.at_ms ?? 0),
          eb.and([eb('at_ms', '=', before?.at_ms ?? 0), eb('seq', '<', before?.seq ?? 0)]),
        ]),
      ),
    )
    .orderBy('at_ms', 'desc')
    .orderBy('seq', 'desc')
    .limit(query.limit)
    .execute();
}
