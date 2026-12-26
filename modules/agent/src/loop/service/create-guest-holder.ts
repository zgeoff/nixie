import type { WiredTx } from '@heynixie/kernel';
import type { GuestUse, OpenGuest } from '../../types.ts';

export interface GuestHolder {
  readonly open: OpenGuest;

  // Gives the key's sandbox up with the transaction. Close the holder once it commits, so the next
  // request gets a new one.
  readonly giveUp: (wired: WiredTx, key: string) => Promise<void>;
  readonly close: () => Promise<void>;
}

interface HeldGuest {
  readonly key: string;
  readonly box: Awaited<ReturnType<GuestUse['open']>>;
}

// Holds the sandbox that a step's requests run in, one request at a time, from the first until the
// step closes it or a request comes for another transcript.
export function createGuestHolder(guest: GuestUse | null): GuestHolder {
  const state: { held: HeldGuest | null } = { held: null };

  const close = async (): Promise<void> => {
    const held = state.held;

    state.held = null;

    await held?.box.close();
  };

  return {
    open: async (key, signal) => {
      if (guest === null) {
        throw new Error('the agent has no sandbox kind to open');
      }

      if (state.held?.key === key) {
        return state.held.box;
      }

      await close();

      const box = await openWithin(guest, key, signal);

      state.held = { key, box };

      return box;
    },
    giveUp: async (wired, key) => {
      await guest?.remove(wired, key);
    },
    close,
  };
}

// A sandbox closes when its signal aborts. The request's own signal ends only the wait here, because
// the guest still tells what a cut request used, and the next request runs in the same sandbox.
async function openWithin(
  guest: GuestUse,
  key: string,
  signal: AbortSignal,
): Promise<HeldGuest['box']> {
  const waiting = new AbortController();

  const onAbort = (): void => {
    waiting.abort();
  };

  signal.addEventListener('abort', onAbort, { once: true });

  if (signal.aborted) {
    onAbort();
  }

  try {
    const box = await guest.open(key, { signal: waiting.signal });

    waiting.signal.throwIfAborted();

    return box;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
