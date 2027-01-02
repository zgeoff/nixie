import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ConfirmedCode, VaultEntry } from './types.ts';
import type { LockChange } from './use-lock-change.ts';
import { useLockChange } from './use-lock-change.ts';
import { writeFirstLock } from './write-first-lock.ts';

export interface EntryLock {
  readonly change: UseMutationResult<void, Error, void>;

  // the unlock, or the set-up of your locks at the first lock
  readonly press: LockChange['press'];

  // the code of the locks that the first lock set up
  readonly recoveryCode: ConfirmedCode | null;
}

// Locks an entry with no tap, or unlocks it with one. The first lock of all sets up your locks with
// one tap.
export function useEntryLock(entry: VaultEntry, onChanged: () => void): EntryLock {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const lockPress = usePress('vault.lock', entry);
  const unlockPress = usePress('vault.unlock', entry);
  const setUp = useLockChange();

  const change = useMutation({
    mutationFn: async () => {
      const input = { entryID: entry.entryID };

      if (entry.isLocked) {
        await runOperation(unlockPress, input);

        return;
      }

      try {
        await runOperation(lockPress, input);
      } catch (error) {
        if (!isMissingLocks(error)) {
          throw error;
        }

        await setUp.change.mutateAsync(() => writeFirstLock(nixie, setUp.waitForPress));

        await runOperation(lockPress, input);
      }
    },
    onSuccess: onChanged,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('vault.read-entries') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('vault.read-lock') }),
      ]),
  });

  return {
    change,
    press: setUp.change.isPending ? setUp.press : unlockPress,
    recoveryCode: setUp.recoveryCode,
  };
}

function isMissingLocks(error: unknown): boolean {
  return (
    error instanceof ActionFailureError &&
    error.result.kind === 'refused' &&
    pickField(error.result.refusal, 'kind') === 'no-lock'
  );
}
