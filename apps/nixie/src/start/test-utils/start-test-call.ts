import { field } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { NixieHost } from '../open-nixie-host.ts';

// Starts a call from a signed-in browser as its page does. The browser plays each reply at once.
// A ring that the tab answers, or the thread that it calls, with the agent when several are there.
type CallTarget =
  | { readonly ringCallID: string }
  | { readonly threadID: string; readonly agentID?: string };

export async function startTestCall(
  nixie: Pick<NixieHost, 'connections' | 'youOn'>,
  sessionID: string,
  target?: CallTarget,
) {
  const desk = nixie.youOn(sessionID);
  const tabID = 'tab-one-1';
  const to = target ?? { threadID: 'conversation' };

  const call =
    'ringCallID' in to
      ? await desk.act('calls.answer', {
          callID: field.id('calls.call').parse(to.ringCallID),
          tabID,
        })
      : await desk.act('calls.start', { tabID, ...to });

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
