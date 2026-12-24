import type { ThreadMessage } from '@heynixie/agent';

export type MessageWords = Pick<
  ThreadMessage,
  'text' | 'messageType' | 'shownItems' | 'pasted' | 'files' | 'pictures' | 'namedFiles' | 'changed'
>;
