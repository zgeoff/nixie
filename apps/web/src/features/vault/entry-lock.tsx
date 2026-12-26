import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { describeLockError } from './describe-lock-error.ts';
import { PasskeyWait } from './passkey-wait.tsx';
import { RecoveryCode } from './recovery-code.tsx';
import type { VaultEntry } from './types.ts';
import { useLockChange } from './use-lock-change.ts';
import { writeFirstLock } from './write-first-lock.ts';

export interface EntryLockProps {
  readonly entry: VaultEntry;
  readonly onChanged: () => void;
}

// Locks an entry with no tap, or unlocks it with one. The first lock of all sets up your locks with
// one tap, and then shows the recovery code.
export function EntryLock(props: EntryLockProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const entry = props.entry;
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
    onSuccess: props.onChanged,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('vault.read-entries') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('vault.read-lock') }),
      ]),
  });

  const setUpWait = {
    state: setUp.change.isPending ? 'waiting-for-tap' : 'idle',
    openSheet: setUp.openSheet,
  } as const;

  return (
    <>
      <button
        className={pageStyles.button}
        disabled={change.isPending}
        onClick={() => {
          change.mutate();
        }}
        type="button"
      >
        {entry.isLocked ? 'Unlock' : 'Lock'}
      </button>
      <PasskeyWait press={unlockPress} />
      <PasskeyWait press={setUpWait} />
      {setUp.recoveryCode === null ? null : (
        <div>
          <p>
            This was your first lock, so nixie set up your locks and asked for one tap to give that
            passkey a copy of the key. Locking asks for no tap from now on.
          </p>
          <RecoveryCode code={setUp.recoveryCode} />
        </div>
      )}
      {change.isError ? <p role="alert">{describeLockError(change.error)}</p> : null}
    </>
  );
}

function isMissingLocks(error: unknown): boolean {
  return (
    error instanceof ActionFailureError &&
    error.result.kind === 'refused' &&
    pickField(error.result.refusal, 'kind') === 'no-lock'
  );
}
