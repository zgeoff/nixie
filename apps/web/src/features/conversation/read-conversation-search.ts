export interface ConversationSearch {
  // the message that a link opens the conversation at
  readonly message?: string;
}

export function readConversationSearch(search: Record<string, unknown>): ConversationSearch {
  const message = search['message'];

  return typeof message === 'string' && message !== '' ? { message } : {};
}
