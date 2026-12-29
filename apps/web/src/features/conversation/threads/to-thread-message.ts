import { match } from 'ts-pattern';
import type { Message } from '../types.ts';
import type { ThreadMessage } from './types.ts';

export function toThreadMessage(
  message: ThreadMessage,
  youID: string,
  agents: ReadonlyMap<string, string>,
): Message {
  const source = message.originThreadID === null ? {} : { threadID: message.originThreadID };

  const actor = match(message.author)
    .returnType<Message['author']>()
    .with({ kind: 'user' }, () => ({ kind: 'actor', actorID: youID }))
    .with({ kind: 'agent' }, () => ({
      kind: 'sender',
      sender: 'assistant',
      ...source,
    }))
    .with({ kind: 'reminder' }, () => ({ kind: 'sender', sender: 'reminder' }))
    .with({ kind: 'feature' }, (author) => ({ kind: 'sender', sender: author.feature }))
    .exhaustive();

  const header = {
    messageID: message.messageID,
    atMs: message.atMs,
    ...(message.originThreadID === null ? {} : { originThreadID: message.originThreadID }),
    ...(message.scheduleID === null ? {} : { scheduleID: message.scheduleID }),
    ...(message.replyTo === null ? {} : { replyTo: message.replyTo }),
    ...(message.sourceMessageID === null ? {} : { sourceMessageID: message.sourceMessageID }),
    ...(message.author.kind === 'agent'
      ? { agentLabel: formatAgentLabel(message.replyAuthor, agents.get(message.author.agentID)) }
      : {}),
  };

  if (message.state === 'fresh-start') {
    return { ...header, author: actor, state: 'fresh-start' };
  }

  if (message.text === null) {
    return { ...header, author: actor, state: 'forgotten' };
  }

  const words = {
    ...header,
    state: 'present' as const,
    text: message.text,
    ...(message.fileIDs === undefined ? {} : { files: message.fileIDs }),
    ...(message.pasted === undefined ? {} : { pasted: message.pasted }),
  };

  if (actor.kind === 'actor') {
    return { ...words, author: actor };
  }

  return { ...words, author: actor };
}

function formatAgentLabel(
  replyAuthor: ThreadMessage['replyAuthor'],
  currentName: string | undefined,
) {
  if (replyAuthor === undefined) {
    return currentName ?? 'Agent';
  }

  if (replyAuthor === null) {
    return 'Agent (name and model unavailable)';
  }

  return `${replyAuthor.name ?? 'Agent (name unavailable)'} · ${replyAuthor.model}`;
}
