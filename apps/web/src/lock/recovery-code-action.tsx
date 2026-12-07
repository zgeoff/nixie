import { ORPCError } from '@orpc/client';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeLockSetupError } from './describe-lock-setup-error';
import type { LockCopyReason } from './lock-copy-error';
import { LockCopyError } from './lock-copy-error';
import { RecoveryCodeNotice } from './recovery-code-notice';
import { writeRecoveryCode } from './write-recovery-code';

const frame = css({ display: 'flex', flexDirection: 'column', gap: '2' });

// Makes a new recovery code for the vault with one tap from a passkey that holds a lock copy, and
// shows it once. The old code stops working when the new one is saved.
export function RecoveryCodeAction(): ReactNode {
  const nixie = useNixieClient();
  const isHydrated = useIsHydrated();

  // the code stays in this state alone, and never in the mutation or the query cache
  const [code, setCode] = useState<string | null>(null);

  const replace = useMutation({
    mutationFn: async () => {
      const made = await writeRecoveryCode(nixie.client);

      setCode(made);
    },
  });

  return (
    <div className={frame}>
      <p>
        The recovery code sets a passkey up to open locked vault entries when no passkey that opens
        them is at hand. Make a new one when you lost yours or someone else saw it. The old code
        then stops working.
      </p>
      <div>
        <button
          disabled={!isHydrated || replace.isPending}
          onClick={() => {
            setCode(null);

            replace.mutate();
          }}
          type="button"
        >
          New recovery code
        </button>
      </div>
      {code === null ? null : (
        <RecoveryCodeNotice
          code={code}
          onDone={() => {
            setCode(null);
          }}
          reason="The vault has a new recovery code, and the old one no longer works."
        />
      )}
      {replace.isError ? <p role="alert">{describeRecoveryCodeError(replace.error)}</p> : null}
    </div>
  );
}

const copyWords: Readonly<Record<LockCopyReason, string>> = {
  no_copy:
    'The passkey you tapped holds no copy of the vault lock key, so it cannot make a recovery code. Nothing changed. Tap a passkey that holds a copy.',
  bad_copy:
    'The copy of the vault lock key on the passkey you tapped did not open, so nothing changed. Tap another passkey that holds a copy.',
  no_prf:
    'The passkey you tapped returned no PRF output, so it cannot make a recovery code. Nothing changed. Tap another passkey that holds a copy.',
};

// One sentence for a new recovery code that was not made or not shown
function describeRecoveryCodeError(error: unknown): string {
  if (error instanceof LockCopyError) {
    return copyWords[error.reason];
  }

  // the server found no lock copy for the passkey, though the challenge still listed one
  if (error instanceof ORPCError && error.code === 'NO_COPY') {
    return copyWords.no_copy;
  }

  // the server refuses a recovery copy made from a challenge that another replacement has passed
  if (error instanceof ORPCError && error.code === 'LOCK_KEY_EXISTS') {
    return 'A newer recovery code was made while this one was on its way, so this one was not saved and is not shown. Use the newer code, or make another.';
  }

  return describeLockSetupError(error);
}
