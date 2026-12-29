import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { useState } from 'react';
import { buildPasskeysQuery } from '../../system/passkeys/build-passkeys-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildLockViewQuery } from './build-lock-view-query.ts';
import type { ConfirmedCode, WaitForPress } from './types.ts';

export interface LockChange {
  readonly change: UseMutationResult<
    ConfirmedCode | null,
    Error,
    () => Promise<ConfirmedCode | null>
  >;
  readonly waitForPress: WaitForPress;

  // Opens the passkey sheet, when the browser refused to open it without another press.
  readonly openSheet: (() => void) | null;

  // The new code of the last change that made one. It sits in this part of the page alone, and goes
  // when you leave the page.
  readonly recoveryCode: ConfirmedCode | null;
}

// Changes your locks, one change at a time, because each one opens the browser's passkey sheet.
export function useLockChange(): LockChange {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [openSheet, setOpenSheet] = useState<(() => void) | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<ConfirmedCode | null>(null);

  const waitForPress: WaitForPress = () =>
    new Promise((resolve) => {
      // a function in state is called, so wrap it
      setOpenSheet(() => () => {
        setOpenSheet(null);
        resolve();
      });
    });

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
      setOpenSheet(null);

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: buildLockViewQuery(nixie).queryKey }),
        queryClient.invalidateQueries({ queryKey: buildPasskeysQuery(nixie).queryKey }),
      ]);
    },
  });

  return { change, waitForPress, openSheet, recoveryCode };
}
