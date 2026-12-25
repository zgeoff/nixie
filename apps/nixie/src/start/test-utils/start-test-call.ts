import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { NixieHost } from '../open-nixie-host.ts';

// Starts a call from a signed-in browser as its page does. The browser plays each reply at once.
export async function startTestCall(
  nixie: Pick<NixieHost, 'connections' | 'youOn'>,
  sessionID: string,
) {
  const call = await nixie.youOn(sessionID).act('calls.start', { tabID: 'tab-one-1' });

  invariant(call.kind === 'done', `the call ended ${JSON.stringify(call)}`);

  const [sound] = nixie.connections;

  invariant(sound !== undefined, 'a call has a connection for its sound');

  const heard: string[] = [];

  const browser = sound.open(
    { callID: call.value.callID },
    {
      send: (data) => {
        if (typeof data === 'string') {
          heard.push(data);
        }

        if (typeof data === 'string' && data.startsWith('finished:')) {
          browser.receive(data.replace('finished', 'drained'));
        }

        return true;
      },
      readWaitingBytes: () => 0,
      close: () => {},
      sessionID,
    },
  );

  await waitFor(() => {
    invariant(heard.includes('ready'), 'the call is not live yet');
  });

  return {
    callID: call.value.callID,
    threadID: call.value.threadID,

    // Closes the browser's connection for the sound, as a lost network does.
    drop: () => {
      browser.closed();
    },
  };
}
