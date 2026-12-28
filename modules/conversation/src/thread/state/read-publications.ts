import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../../chat/types.ts';
import type { PublicationRow } from '../types.ts';

export interface PublicationQuery {
  readonly threadID: string;

  // Only what this membership is a reader of. Left out, every publication, as the user reads.
  readonly membershipID?: string;
  readonly messageID?: string;

  // Only what was published before or after this place in the log.
  readonly beforeSeq?: number;
  readonly afterSeq?: number;
  readonly isOldestFirst?: boolean;
  readonly limit: number;
}

export function readPublications(
  tx: ReadTx<ChatScope>,
  query: PublicationQuery,
): Promise<readonly PublicationRow[]> {
  let select = tx.db
    .selectFrom('conversation_publications')
    .selectAll()
    .where('thread_id', '=', query.threadID);

  const membershipID = query.membershipID;

  if (membershipID !== undefined) {
    select = select
      .where('audience', '=', 'members')
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('conversation_readers')
            .select('conversation_readers.message_id')
            .whereRef('conversation_readers.thread_id', '=', 'conversation_publications.thread_id')
            .whereRef(
              'conversation_readers.message_id',
              '=',
              'conversation_publications.message_id',
            )
            .where('conversation_readers.membership_id', '=', membershipID),
        ),
      );
  }

  if (query.messageID !== undefined) {
    select = select.where('message_id', '=', query.messageID);
  }

  if (query.beforeSeq !== undefined) {
    select = select.where('seq', '<', query.beforeSeq);
  }

  if (query.afterSeq !== undefined) {
    select = select.where('seq', '>', query.afterSeq);
  }

  const order = query.isOldestFirst === true ? 'asc' : 'desc';

  return select.orderBy('seq', order).limit(query.limit).execute();
}
