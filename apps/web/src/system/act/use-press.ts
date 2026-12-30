import type { InputOf, OperationName } from '@heynixie/contract';
import { useEffect, useRef, useState } from 'react';
import { P, match } from 'ts-pattern';
import { pickSessionFailure } from '../session/pick-session-failure.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { openPresses } from './open-presses.ts';
import type { OpenPress } from './open-presses.ts';
import { runTappedPress } from './run-tapped-press.ts';
import type { Press, PressEnd } from './types.ts';

const keptMs = 120_000;

// One button that changes something. Its ID lasts until nixie answers, so a press repeated after a
// lost answer acts once, also from another screen. Another input is another press, and so is one
// made once the page showed something newer, or 2 minutes after no answer.
export function usePress<Name extends OperationName>(
  name: Name,

  // What the page shows of the thing the press changes, compared by identity: a value as a query
  // answered it, which changes with each change, also a change back, or an ID that never comes back.
  // A value built on each render would give every press a new ID.
  shown: unknown,

  // Where the open presses stay in place of the page's own list, for an input that holds a secret:
  // an open press keeps its input. 'none' for an operation whose answer nixie keeps no copy of, such as
  // one that shows a secret: each press then runs anew, with no ID.
  ownPresses?: Map<string, OpenPress> | 'none',
): Press<Name> {
  const nixie = useNixieClient();
  const [state, setState] = useState<Press<Name>['state']>('idle');
  const [openSheet, setOpenSheet] = useState<(() => void) | null>(null);
  const screen = useRef(new AbortController());

  useEffect(() => {
    const controller = new AbortController();

    screen.current = controller;

    return () => {
      controller.abort();
    };
  }, []);

  const run = async (input: InputOf<Name>): Promise<PressEnd<Name>> => {
    const signal = screen.current.signal;

    const left = new Error('The passkey button left the page.');

    const open =
      ownPresses === 'none'
        ? new Map<string, OpenPress>()
        : (ownPresses ?? openPresses.get(nixie) ?? new Map<string, OpenPress>());

    const key = JSON.stringify([name, input]);
    const kept = open.get(key);
    const sinceEndMs = nixie.now() - (kept?.endedAtMs ?? nixie.now());

    const isKept =
      kept !== undefined && Object.is(kept.shown, shown) && sinceEndMs >= 0 && sinceEndMs < keptMs;

    const clientActionID = isKept ? kept.clientActionID : crypto.randomUUID();

    if (ownPresses === undefined) {
      openPresses.set(nixie, open);
    }

    open.set(key, { clientActionID, shown, endedAtMs: null });

    setState('sending');

    // nixie answered, so the next press is a new one
    const end = (): void => {
      if (open.get(key)?.clientActionID === clientActionID) {
        open.delete(key);
      }
    };

    // The next press is the same one, unless another screen had the answer to it.
    const keep = (): void => {
      if (open.get(key)?.clientActionID === clientActionID) {
        open.set(key, { clientActionID, shown, endedAtMs: nixie.now() });
      }
    };

    try {
      const ended = await runTappedPress(nixie, name, input, {
        clientActionID: ownPresses === 'none' ? null : clientActionID,
        onWait: () => {
          setState('waiting-for-tap');
        },
        onSend: () => {
          setState('sending');
        },
        waitForPress: () =>
          new Promise((resolve, reject) => {
            if (signal.aborted) {
              reject(left);

              return;
            }

            const cancel = (): void => {
              reject(left);
            };

            signal.addEventListener('abort', cancel, { once: true });

            // a function in state is called, so wrap it
            setOpenSheet(() => () => {
              signal.removeEventListener('abort', cancel);

              setOpenSheet(null);
              resolve();
            });
          }),
        onRetry: () => {
          setState('retrying');
        },
      });

      if (isStillOpen(ended)) {
        keep();
      } else {
        end();
      }

      return ended;
    } catch (error) {
      if (error === left) {
        keep();

        return { kind: 'tap-cancelled' };
      }

      if (pickSessionFailure(error) === 'locked') {
        // nixie may have done it, and keeps the answer from a locked browser
        keep();
      } else {
        end();
      }

      throw error;
    } finally {
      setState('idle');
    }
  };

  return { name, run, state, openSheet };
}

// No answer came, no tap allowed it, or nixie stopped before the action began.
function isStillOpen(ended: PressEnd<OperationName>): boolean {
  return match(ended)
    .with(
      { kind: P.union('no-answer', 'tap-cancelled', 'no-passkey', 'tap-refused', 'lock-closed') },
      () => true,
    )
    .with({ kind: 'stopped' }, (stopped) => !stopped.hasBegun)
    .with(
      {
        kind: P.union(
          'done',
          'sending',
          'sent',
          'asked',
          'denied',
          'invalid',
          'refused',
          'rejected',
          'withdrawn',
          'expired',
          'unreachable',
          'revoked',
          'failed',
        ),
      },
      () => false,
    )
    .exhaustive();
}
