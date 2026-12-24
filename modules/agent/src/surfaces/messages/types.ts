import type { ThreadMessage } from '../../types.ts';

export type MessageWords = Pick<
  ThreadMessage,
  'text' | 'messageType' | 'shownItems' | 'pasted' | 'files' | 'pictures' | 'changed'
>;
