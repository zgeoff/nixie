import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

export async function nameAccountSubject(
  subject: SubjectRef,
  read: ReadAct,
): Promise<string | null> {
  const listed = await read('google.list-accounts', {});

  const account = listed.accounts.find((one) => one.accountID === subject.id);

  return account === undefined ? null : `the Google account ${account.address}`;
}
