import { ignoreRejection } from '@zgeoff/std';
import { use, useEffect, useReducer } from 'react';
import { MicrophoneContext } from './microphone-context.ts';
import { pickMicrophoneAccess } from './pick-microphone-access.ts';
import type { Microphone, MicrophoneAccess, MicrophoneEvent } from './types.ts';

export interface MicrophoneAccessState {
  readonly access: MicrophoneAccess;

  // Asks the browser for the microphone, and lets go of it at once. It does nothing while an earlier
  // request is open, or when the microphone is on already.
  readonly request: () => void;
}

// Whether this browser lets the page listen, which it follows as you change it in the site settings.
export function useMicrophoneAccess(): MicrophoneAccessState {
  const microphone = use(MicrophoneContext);
  const [access, send] = useReducer(pickMicrophoneAccess, 'checking');

  useEffect(() => {
    const controller = new AbortController();

    ignoreRejection(
      followMicrophonePermission(microphone, send, controller.signal),
      'a browser that hides the permission counts as not asked yet',
    );

    return () => {
      controller.abort();
    };
  }, [microphone]);

  return {
    access,
    request: () => {
      if (pickMicrophoneAccess(access, { kind: 'requested' }) === access) {
        return;
      }

      send({ kind: 'requested' });

      ignoreRejection(
        runMicrophoneRequest(microphone, send),
        'a refused microphone changes the access that the page shows',
      );
    },
  };
}

type SendEvent = (event: MicrophoneEvent) => void;

async function followMicrophonePermission(
  microphone: Microphone,
  send: SendEvent,
  signal: AbortSignal,
): Promise<void> {
  if (!microphone.hasMediaDevices()) {
    send({ kind: 'no-devices' });

    return;
  }

  const permission = await microphone.queryPermission();

  if (signal.aborted) {
    return;
  }

  send({ kind: 'permission-read', state: permission?.state ?? null });

  permission?.addEventListener(
    'change',
    () => {
      send({ kind: 'permission-changed', state: permission.state });
    },
    { signal },
  );
}

async function runMicrophoneRequest(microphone: Microphone, send: SendEvent): Promise<void> {
  try {
    const stream = await microphone.openMedia({ audio: true });

    for (const track of stream.getTracks()) {
      track.stop();
    }

    send({ kind: 'granted' });

    return;
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'NotAllowedError') {
      send({ kind: 'not-started' });

      return;
    }
  }

  // Chrome refuses with NotAllowedError both when you block the site and when you only close the
  // prompt, and only the permission tells the two apart.
  const permission = await microphone.queryPermission();

  send({ kind: 'refused', state: permission?.state ?? null });
}
