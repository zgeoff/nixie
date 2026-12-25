import { use, useState } from 'react';
import { MicrophoneContext } from '../../../system/microphone/microphone-context.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { CallBrowserContext } from '../call-browser-context.ts';
import { callSessions } from './call-sessions.ts';
import type { CallSession } from './create-call-session.ts';
import { createCallSession } from './create-call-session.ts';

// The call of this tab, which the first page to ask makes.
export function useCallSession(): CallSession {
  const nixie = useNixieClient();
  const microphone = use(MicrophoneContext);
  const browser = use(CallBrowserContext);

  const [session] = useState(() => {
    const made =
      callSessions.get(nixie.client) ??
      createCallSession({ nixie, microphone, browser, tabID: crypto.randomUUID() });

    callSessions.set(nixie.client, made);

    return made;
  });

  return session;
}
