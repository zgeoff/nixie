import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { readCaller } from './read-caller.ts';
import { readMembershipID } from './state/read-membership-id.ts';
import type { ConversationCaller } from './types.ts';

// A runner record holds all an inbox was given, so an agent reads only its own participant's.
export async function readIsRecordReadable(
  tx: ReadTx<ChatScope>,
  options: Pick<CreateConversationOptions, 'userIDs' | 'readOriginalAgentID'>,
  asker: ConversationCaller,
  inboxID: string,
): Promise<boolean> {
  const caller = await readCaller(tx, options, asker);
  const membershipID = await readMembershipID(tx, inboxID);

  return match(caller)
    .with({ kind: 'user' }, () => membershipID !== null)
    .with({ kind: 'inbox' }, (asking) => asking.inbox.membershipID === membershipID)
    .with({ kind: 'other' }, { kind: 'unbound' }, () => false)
    .exhaustive();
}
