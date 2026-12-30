import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import { quietMatch } from './quiet-match.ts';

export const OFFERS = {
  quiet: {
    description:
      'The conversation has been quiet for a while inside part of the day, such as at night. It comes at most once each time the window opens, and passes over a window that never goes quiet.',
    match: quietMatch,
    whileRunning: 'skip',
    message: CHAT_MESSAGE_TYPES.wentQuiet,
  },
} as const;
