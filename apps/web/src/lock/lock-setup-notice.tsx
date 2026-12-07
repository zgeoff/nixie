import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeLockSetupError } from './describe-lock-setup-error';
import type { LockCopyReason } from './lock-copy-error';
import { LockSetupError } from './lock-setup-error';
import { parseRecoveryCode } from './parse-recovery-code';
import type { SetupSource } from './write-passkey-setup';
import { writePasskeySetup } from './write-passkey-setup';

export interface LockSetupNoticeProps {
  // why the passkey that was tapped could not open the entry
  readonly reason: LockCopyReason;
}

const reasons: Readonly<Record<LockCopyReason, string>> = {
  no_copy:
    'The passkey you tapped holds no copy of the vault lock key, so it cannot open a locked entry. Nothing changed.',
  bad_copy:
    'The copy of the vault lock key on the passkey you tapped did not open, so it cannot open a locked entry. Nothing changed.',
  no_prf:
    'The passkey you tapped returned no PRF output, so it can never open a locked entry. Nothing changed.',
};

const frame = css({ display: 'flex', flexDirection: 'column', gap: '2' });
const actions = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '2' });

// Says that the tapped passkey cannot open a locked entry, names the passkeys that can, and offers
// to set the tapped one up: with a tap from a passkey that holds a copy, or with the recovery code.
export function LockSetupNotice(props: LockSetupNoticeProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const codeInput = useRef<HTMLInputElement>(null);
  const passkeys = useQuery(nixie.queryUtils.passkeys.list.queryOptions());

  const holders = (passkeys.data?.passkeys ?? [])
    .filter((passkey) => passkey.revokedAt === null && passkey.hasLockCopy)
    .map((passkey) => passkey.label);

  // The mutation reads the recovery code when it sends, so the code sits in no state and no cache,
  // and the input is emptied before the first prompt.
  const setup = useMutation({
    mutationFn: async (kind: SetupSource['kind']) => {
      if (kind === 'passkey') {
        return writePasskeySetup(nixie.client, { kind });
      }

      const code = parseRecoveryCode(codeInput.current?.value ?? '');

      if (codeInput.current !== null) {
        codeInput.current.value = '';
      }

      if (code === null) {
        throw new LockSetupError('bad_code');
      }

      try {
        return await writePasskeySetup(nixie.client, { kind, code });
      } finally {
        code.fill(0);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.passkeys.key() }),
  });

  return (
    <div className={frame}>
      <p role="alert">
        {reasons[props.reason]}{' '}
        {holders.length === 0
          ? 'No passkey holds a copy now.'
          : `Try again with a passkey that holds a copy: ${holders.join(', ')}.`}
      </p>
      {props.reason === 'no_prf' || setup.isSuccess ? null : (
        <>
          <p>
            To open locked entries with the passkey you tapped, set it up. You tap a passkey that
            holds a copy first, then the passkey to set up.
          </p>
          <div className={actions}>
            <button
              disabled={!isHydrated || setup.isPending || holders.length === 0}
              onClick={() => {
                setup.mutate('passkey');
              }}
              type="button"
            >
              Set up with 2 taps
            </button>
          </div>
          <form
            aria-label="Set up with the recovery code"
            className={actions}
            onSubmit={(event) => {
              event.preventDefault();
              setup.mutate('recovery_code');
            }}
          >
            <label>
              Recovery code{' '}
              <input
                autoCapitalize="characters"
                autoComplete="off"
                disabled={!isHydrated || setup.isPending}
                name="recovery-code"
                ref={codeInput}
                spellCheck={false}
                type="text"
              />
            </label>
            <button disabled={!isHydrated || setup.isPending} type="submit">
              Set up with the recovery code
            </button>
          </form>
        </>
      )}
      {setup.isSuccess ? (
        <p role="status">
          That passkey now holds a copy of the vault lock key. Try again, and tap it.
        </p>
      ) : null}
      {setup.isError ? <p role="alert">{describeLockSetupError(setup.error)}</p> : null}
    </div>
  );
}
