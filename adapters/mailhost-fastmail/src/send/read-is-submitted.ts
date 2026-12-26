import { JMAP_SCHEMAS } from '../jmap/jmap-schemas.ts';
import type { JMAPAccount } from '../types.ts';

// Whether Fastmail took the mail for delivery, though it still lies in the drafts.
export async function readIsSubmitted(account: JMAPAccount, emailID: string): Promise<boolean> {
  const found = await account.call(
    'EmailSubmission/query',
    { filter: { emailIds: [emailID] }, limit: 1 },
    JMAP_SCHEMAS.found,
  );

  return found.ids.length > 0;
}
