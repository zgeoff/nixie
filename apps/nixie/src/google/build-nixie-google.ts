import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createGoogle } from '@heynixie/google';
import type { GoogleOptions } from '@heynixie/google';
import { buildSignInReturnURL } from '@heynixie/http-surface';
import { DEFAULT_OWNER_NAME } from '@heynixie/instructions';
import { GOOGLE_SETTINGS, WAKE_SETTINGS } from '../start/constants.ts';
import type { NixieParts } from '../start/types.ts';

// Your Google accounts, whose news the conversation hears. With no web address, Google has nowhere to
// send your browser back to, so no account can be connected.
export function buildNixieGoogle(
  parts: Pick<NixieParts, 'clock' | 'google' | 'origin' | 'ownerName' | 'pages' | 'wakes'>,
  ports: Pick<GoogleOptions, 'readShortID' | 'readZone'> & {
    readonly tagLinks: NonNullable<GoogleOptions['tagLinks']>;
  },
) {
  const times = { ...GOOGLE_SETTINGS, ...parts.google };
  const wakes = { ...WAKE_SETTINGS, ...parts.wakes };

  return createGoogle({
    news: { threadID: CONVERSATION_THREAD_ID },
    runType: 'tasks.run',
    ownerName: parts.ownerName ?? DEFAULT_OWNER_NAME,
    returnURL: parts.origin === undefined ? null : buildSignInReturnURL(parts.origin),
    clock: parts.clock,
    ...ports,
    reader: parts.pages?.reader ?? null,
    gmailPollIntervalMs: times.gmailPollIntervalMs,
    breakNoticeMs: times.breakNoticeMs,
    replyExpiryMs: wakes.replyExpiryMs,
    wakeWindowMs: wakes.windowMs,
  });
}
