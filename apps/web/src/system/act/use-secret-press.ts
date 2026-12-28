import type { InputOf, OperationName } from '@heynixie/contract';
import { useEffect, useRef, useState } from 'react';
import { P, match } from 'ts-pattern';
import { pickSessionFailure } from '../session/pick-session-failure.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { runTappedPress } from './run-tapped-press.ts';
import type { Press, PressEnd } from './types.ts';

const keptMs = 120_000;

type PressInput<Name extends OperationName> =
  | InputOf<Name>
  | ((clientActionID: string) => InputOf<Name>);

interface SecretPress<Name extends OperationName> extends Press<Name> {
  readonly reset: () => void;
  readonly run: (input: PressInput<Name>) => Promise<PressEnd<Name>>;
}

// The form tells us when it changes. Keep only the ID, never a copy of the fields.
export function useSecretPress<Name extends OperationName>(
  name: Name,
  makeID?: () => string,

  // What the page shows of the thing the press changes, compared by identity, so a press made once
  // the page showed something newer takes a new ID. Never pass a field of the form.
  shown?: unknown,
): SecretPress<Name> {
  const pending = useRef<{ id: string; shown: unknown; endedAtMs: number | null } | null>(null);

  const reset = (): void => {
    pending.current = null;
  };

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

  const run: SecretPress<Name>['run'] = async (input) => {
    const signal = screen.current.signal;

    const left = new Error('The passkey button left the page.');

    const kept = pending.current;
    const sinceEndMs = kept === null || kept.endedAtMs === null ? 0 : nixie.now() - kept.endedAtMs;

    const isKept =
      kept !== null && Object.is(kept.shown, shown) && sinceEndMs >= 0 && sinceEndMs < keptMs;

    const retryID = isKept ? kept.id : undefined;
    let id: string | undefined;
    let fields: InputOf<Name>;
    const buildsInput = isInputBuilder<Name>(input);

    if (buildsInput) {
      id = retryID ?? crypto.randomUUID();
      fields = input(id);
    } else {
      id = retryID ?? makeID?.();
      fields = input;
    }

    const press = id === undefined ? null : { id, shown, endedAtMs: null };

    pending.current = press;

    setState('sending');

    const end = (keep: boolean): void => {
      if (press !== null && pending.current === press) {
        pending.current = keep ? { id: press.id, shown, endedAtMs: nixie.now() } : null;
      }
    };

    try {
      const ended = await runTappedPress(nixie, name, fields, {
        clientActionID: buildsInput ? null : (id ?? null),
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

      end(isStillOpen(ended));

      return ended;
    } catch (error) {
      end(error === left || pickSessionFailure(error) === 'locked');

      if (error === left) {
        return { kind: 'tap-cancelled' };
      }

      throw error;
    } finally {
      setState('idle');
    }
  };

  return { name, run, state, openSheet, reset };
}

function isInputBuilder<Name extends OperationName>(
  input: PressInput<Name>,
): input is (clientActionID: string) => InputOf<Name> {
  return typeof input === 'function';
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
