import type { OrdinaryMessage } from './types.ts';

type RecentChatLine =
  | { readonly who: 'user' | 'assistant'; readonly text: string }
  | {
      readonly who: 'others';
      readonly text: string;
      readonly sentBy: { readonly agentID: string; readonly thread?: string };
    };

export function collectChatLine(
  message: OrdinaryMessage,
  agentID: string | null,
): RecentChatLine[] {
  if (message.words === null || message.turnID !== null) {
    return [];
  }

  const text = message.words.text;
  const author = message.author;

  if (author.kind === 'user') {
    return [{ who: 'user', text }];
  }

  if (author.kind !== 'agent') {
    return [];
  }

  if (author.agentID === agentID && message.replyAuthor !== undefined) {
    return [{ who: 'assistant', text }];
  }

  return [
    {
      who: 'others',
      text,
      sentBy: {
        agentID: author.agentID,
        ...(message.originThreadID === null ? {} : { thread: message.originThreadID }),
      },
    },
  ];
}
