import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { ACCOUNT_SUBJECT_TYPE } from '../../constants.ts';
import type { GoogleScope } from '../../types.ts';
import type { MailMatch } from './mail-match.ts';
import { readWaitSubjects } from './read-wait-subjects.ts';

// What a wait is about. Forgetting any of it ends the wait.
export async function readWaitCopies(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'readSubjectState'>,
  match: MailMatch,
): Promise<readonly SubjectRef[]> {
  const subjects = await readWaitSubjects(tx, match);

  const accountIDs = new Set([
    ...subjects.flatMap((subject) => subject.accountID ?? []),
    ...(match.accountID === undefined ? [] : [match.accountID]),
  ]);

  return [
    ...[...accountIDs].map((id) => ({ type: ACCOUNT_SUBJECT_TYPE, id })),
    ...subjects.map((subject) => ({ type: subject.type, id: subject.id })),
  ];
}
