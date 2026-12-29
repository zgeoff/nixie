import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { readParticipation } from './read-participation.ts';
import type { OrdinaryOptions } from './types.ts';

export async function readAuthor(
  tx: ReadTx<ChatScope>,
  action: ActionOrigin,
  options: OrdinaryOptions,
) {
  if (action.actor.id === options.userID) {
    return { author: { kind: 'user' }, sourceInboxID: undefined, originThreadID: null } as const;
  }

  const agentID = await options.readAgentID(tx.wired, action.actor.id);

  if (agentID === null) {
    return null;
  }

  const sourceInboxID = action.cause.findLast(
    (subject) => subject.type === THREAD_SUBJECT_TYPE,
  )?.id;

  const source = sourceInboxID === undefined ? null : await readParticipation(tx, sourceInboxID);

  if (source !== null && source.agentID !== agentID) {
    return null;
  }

  if (
    source === null &&
    sourceInboxID !== undefined &&
    (await readParticipation(tx, sourceInboxID, 'historical')) !== null
  ) {
    return null;
  }

  return {
    author: { kind: 'agent', agentID },
    sourceInboxID,
    originThreadID: source?.threadID ?? null,
  } as const;
}
