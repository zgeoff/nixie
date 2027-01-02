import type { OrdinaryMessage } from './types.ts';

// What the log names as the sender of a message, or null for the user's own.
export function pickRecordSender(message: Pick<OrdinaryMessage, 'author' | 'originThreadID'>) {
  const author = message.author;

  if (author.kind === 'agent') {
    return {
      agentID: author.agentID,
      ...(message.originThreadID === null ? {} : { thread: message.originThreadID }),
    };
  }

  if (author.kind === 'feature') {
    return { feature: author.feature };
  }

  return null;
}
