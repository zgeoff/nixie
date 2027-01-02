import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { Press } from '../../system/act/types.ts';
import { buildPasskeysQuery } from '../../system/passkeys/build-passkeys-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildLockViewQuery } from './build-lock-view-query.ts';
import { LockStepError } from './lock-step-error.ts';
import type { ConfirmedCode, WaitForPress } from './types.ts';

export interface LockChange {
  readonly change: UseMutationResult<
    ConfirmedCode | null,
    Error,
    () => Promise<ConfirmedCode | null>
  >;
  readonly waitForPress: WaitForPress;

  // What the change waits for, as the wait of any press.
  readonly press: Pick<Press<never>, 'openSheet' | 'state'>;

  // The new code of the last change that made one. It sits in this part of the page alone, and goes
  // when you leave the page.
  readonly recoveryCode: ConfirmedCode | null;
}

// Changes your locks, one change at a time, because each one opens the browser's passkey sheet.
export function useLockChange(): LockChange {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [waiting, setWaiting] = useState<PromiseWithResolvers<void> | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<ConfirmedCode | null>(null);
  const isOpen = useRef(false);

  // The same wait as in the state, which React can drop when the page goes before it draws.
  const held = useRef<PromiseWithResolvers<void> | null>(null);

  // A change that waits as the page goes ends, so it overwrites the key it holds.
  useEffect(() => {
    isOpen.current = true;

    return () => {
      isOpen.current = false;
      held.current?.reject(buildLeftError());
    };
  }, []);

  const waitForPress: WaitForPress = () => {
    if (!isOpen.current) {
      return Promise.reject(buildLeftError());
    }

    const next = Promise.withResolvers<void>();

    // A wait that another takes the place of can never have its press.
    held.current?.reject(buildLeftError());
    held.current = next;

    setWaiting(next);

    return next.promise;
  };

  const change = useMutation({
    mutationFn: (run: () => Promise<ConfirmedCode | null>) => run(),
    gcTime: 0,
    onSuccess: (code) => {
      setRecoveryCode(code);

      if (code !== null) {
        // The page may have read a newer code of another tab since.
        queryClient.setQueryData(buildLockViewQuery(nixie).queryKey, (read) =>
          read?.lock?.publicKeyDigest === code.view.publicKeyDigest &&
          read.lock.recoveryVersion > code.view.recoveryVersion
            ? read
            : { lock: code.view, isSetUp: true, locked: code.view.locked },
        );
      }
    },
    onSettled: async () => {
      setWaiting(null);

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: buildLockViewQuery(nixie).queryKey }),
        queryClient.invalidateQueries({ queryKey: buildPasskeysQuery(nixie).queryKey }),
      ]);
    },
  });

  const openSheet =
    waiting === null
      ? null
      : () => {
          setWaiting(null);

          waiting.resolve();
        };

  return {
    change,
    waitForPress,
    press: { state: change.isPending ? 'waiting-for-tap' : 'idle', openSheet },
    recoveryCode,
  };
}

function buildLeftError(): LockStepError {
  return new LockStepError('You left before the passkey, so nothing changed.');
}
