import type { GuestAsk, GuestReply } from '@heynixie/computer-wire';
import type { AskContext, Desk } from '../daemon/types.ts';
import type { VNCLinkEvents } from '../vnc/types.ts';

export interface StubDesk extends Desk {
  // the kind of each ask that began, and what became of the desk, in order
  readonly calls: string[];

  // lets the next ask that waits go on
  readonly release: () => void;

  // the screen's own events, once somebody watches
  readonly screens: VNCLinkEvents[];
  readonly typed: Uint8Array[];
}

// A desk with no display. A run waits for its release or its abort, a saved page for its release
// alone, a read asks nixie to open a fill and gives back what it heard, and every other ask is done
// at once.
export function createStubDesk(): StubDesk {
  const calls: string[] = [];
  const screens: VNCLinkEvents[] = [];
  const typed: Uint8Array[] = [];
  const waiting: (() => void)[] = [];

  return {
    calls,
    screens,
    typed,
    release: () => {
      waiting.shift()?.();
    },
    answer: (ask, context) => {
      calls.push(ask.kind);

      return answer(ask, context, waiting);
    },
    openScreen: (events) => {
      screens.push(events);

      return Promise.resolve({
        write: (bytes) => {
          typed.push(bytes);
        },
        flush: () => {
          calls.push('screen flushed');
        },
        end: () => {
          calls.push('screen ended');
        },
      });
    },
    stop: () => {
      calls.push('stopped');

      return Promise.resolve();
    },
  };
}

async function answer(
  ask: GuestAsk,
  context: AskContext,
  waiting: (() => void)[],
): Promise<GuestReply> {
  if (ask.kind === 'run' || ask.kind === 'save-page') {
    const released = Promise.withResolvers<void>();

    waiting.push(released.resolve);

    if (ask.kind === 'run') {
      context.signal.addEventListener('abort', () => {
        released.resolve();
      });
    }

    await released.promise;
  }

  if (ask.kind === 'read') {
    const values = await context.openFill({ origin: 'https://shop.example', controls: [] });

    return { kind: 'file', base64: JSON.stringify(values) };
  }

  return { kind: 'done' };
}
