import type { ReadTx } from '@heynixie/kernel';
import type { GoogleScope } from '../../types.ts';
import { MESSAGE_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { MailMatch } from './mail-match.ts';

export interface WaitSubject {
  readonly type: typeof THREAD_SUBJECT_TYPE | typeof MESSAGE_SUBJECT_TYPE;
  readonly id: string;

  // The account that it belongs to, or null for one that nixie doesn't know or that you forgot.
  readonly accountID: string | null;
}

// The thread and the sent mail that a wait asks for.
export async function readWaitSubjects(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'readSubjectState'>,
  match: Pick<MailMatch, 'answersID' | 'threadID'>,
): Promise<readonly WaitSubject[]> {
  const subjects: WaitSubject[] = [];

  if (match.threadID !== undefined) {
    const row = await tx.db
      .selectFrom('google_items')
      .select('account_id')
      .where('item_id', '=', match.threadID)
      .where('type', '=', THREAD_SUBJECT_TYPE)
      .executeTakeFirst();

    const accountID = row?.account_id ?? null;
    const subject = { type: THREAD_SUBJECT_TYPE, id: match.threadID } as const;

    const state = await tx.readSubjectState(subject);

    subjects.push({ ...subject, accountID: state === 'present' ? accountID : null });
  }

  if (match.answersID !== undefined) {
    const row = await tx.db
      .selectFrom('google_sent')
      .select('account_id')
      .where('message_id', '=', match.answersID)
      .executeTakeFirst();

    const accountID = row?.account_id ?? null;
    const subject = { type: MESSAGE_SUBJECT_TYPE, id: match.answersID } as const;

    const state = await tx.readSubjectState(subject);

    subjects.push({ ...subject, accountID: state === 'present' ? accountID : null });
  }

  return subjects;
}
