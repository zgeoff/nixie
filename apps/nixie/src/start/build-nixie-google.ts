import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createGoogle } from '@heynixie/google';
import { buildSignInReturnURL } from '@heynixie/http-surface';
import { DEFAULT_OWNER_NAME } from '@heynixie/instructions';
import { TASK_RUN_TYPE } from './constants.ts';
import type { NixieParts } from './types.ts';

// How long nixie keeps the words of a mail, an event or a file after it last showed the item.
const KEEP_SEEN_MS = 90 * 24 * 60 * 60 * 1000;

// Your Google accounts, whose news the conversation hears. With no web address, Google has nowhere to
// send your browser back to, so no account can be connected.
export function buildNixieGoogle(parts: Pick<NixieParts, 'origin' | 'ownerName'>) {
  return createGoogle({
    news: { threadID: CONVERSATION_THREAD_ID },
    runType: TASK_RUN_TYPE,
    ownerName: parts.ownerName ?? DEFAULT_OWNER_NAME,
    returnURL: parts.origin === undefined ? null : buildSignInReturnURL(parts.origin),
    keepSeenMs: KEEP_SEEN_MS,
  });
}
