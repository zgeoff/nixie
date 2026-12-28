import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { ORIGINAL_MEMBERSHIP_ID } from './constants.ts';
import { readCaller } from './read-caller.ts';
import { readMembershipID } from './state/read-membership-id.ts';
import type { ConversationCaller } from './types.ts';

// A runner record holds all an inbox was given, raw results too, so an agent reads only its own. A
// follow-up is told the messages of the work before it and reads none of that work's record.
export async function readIsRecordReadable(
  tx: ReadTx<ChatScope>,
  options: Pick<CreateConversationOptions, 'userIDs' | 'readAgentID'>,
  asker: ConversationCaller,
  inboxID: string,
): Promise<boolean> {
  const caller = await readCaller(tx, options, asker);
  const membershipID = await readMembershipID(tx, inboxID);

  return (
    match(caller)
      .with({ kind: 'user' }, () => membershipID !== null)
      .with({ kind: 'inbox' }, (asking) => asking.inbox.inboxID === inboxID)

      // Work outside every conversation thread reads the original record, as it always has.
      .with({ kind: 'other' }, () => membershipID === ORIGINAL_MEMBERSHIP_ID)
      .with({ kind: 'unbound' }, () => false)
      .exhaustive()
  );
}
