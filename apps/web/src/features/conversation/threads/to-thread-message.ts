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
    ...(message.visibility === 'transcript' || message.author.kind === 'reminder'
      ? { visibility: 'transcript' as const }
      : {}),
    ...(message.originThreadID === null ? {} : { originThreadID: message.originThreadID }),
    ...(message.scheduleID === null ? {} : { scheduleID: message.scheduleID }),
    ...(message.sourceMessageID === null ? {} : { sourceMessageID: message.sourceMessageID }),
    ...(message.replyTo === null ? {} : { replyTo: message.replyTo }),
    ...(message.about === undefined ? {} : { about: message.about }),
    ...(message.author.kind === 'agent'
      ? formatAuthorship(message.replyAuthor, agents.get(message.author.agentID))
      : {}),
  };

  if (message.state === 'fresh-start') {
    return { ...header, author: actor, state: 'fresh-start' };
  }

  if (message.text === null) {
    return { ...header, author: actor, state: 'forgotten' };
  }

  return {
    ...header,
    author: actor,
    state: 'present',
    text: message.text,
    ...(message.fileIDs === undefined ? {} : { files: message.fileIDs }),
  };
}

function formatAuthorship(
  replyAuthor: ThreadMessage['replyAuthor'],
  currentName: string | undefined,
) {
  if (replyAuthor === undefined) {
    return currentName === undefined
      ? { agentLabel: 'Agent' }
      : { agentName: currentName, agentLabel: currentName };
  }

  if (replyAuthor === null) {
    return { agentLabel: 'Agent (name and model unavailable)' };
  }

  return replyAuthor.name === null
    ? { agentLabel: `Agent (name unavailable) · ${replyAuthor.model}` }
    : { agentName: replyAuthor.name, agentLabel: `${replyAuthor.name} · ${replyAuthor.model}` };
}
