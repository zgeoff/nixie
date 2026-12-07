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

  // the credential of the passkey that was tapped, which is the one a setup gives a copy
  readonly credentialID: string;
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
  const typedCode = useRef<Uint8Array<ArrayBuffer> | null>(null);

  // the notice reads the list again each time it shows, because a list read earlier may miss a copy
  // that another session added since
  const passkeys = useQuery({
    ...nixie.queryUtils.passkeys.list.queryOptions(),
    refetchOnMount: 'always',
  });

  // null until the newest read of the list has ended well, so a slow or failed read, a read that
  // waits for a connection, or a list from before a refresh, claims nothing about the passkeys
  const holders =
    passkeys.isSuccess && passkeys.fetchStatus === 'idle'
      ? passkeys.data.passkeys
          .filter((passkey) => passkey.revokedAt === null && passkey.hasLockCopy)
          .map((passkey) => passkey.label)
      : null;

  // The form hands the recovery code over as bytes in a ref when it is submitted, so the code sits
  // in no state and no cache. The setup runs at once whatever the network, because one that waited
  // for a connection would keep those bytes until it ran.
  const setup = useMutation({
    networkMode: 'always',
    mutationFn: async (kind: SetupSource['kind']) => {
      if (kind === 'passkey') {
        await writePasskeySetup(nixie.client, props.credentialID, { kind });

        return;
      }

      const code = typedCode.current;

      typedCode.current = null;

      if (code === null) {
        throw new LockSetupError('bad_code');
      }

      try {
        await writePasskeySetup(nixie.client, props.credentialID, { kind, code });
      } finally {
        code.fill(0);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.passkeys.key() }),
  });

  return (
    <div className={frame}>
      <p role="alert">
        {reasons[props.reason]} {describeHolders(holders, passkeys.isError || passkeys.isPaused)}
      </p>
      {props.reason === 'no_prf' || setup.isSuccess ? null : (
        <>
          <p>
            To open locked entries with the passkey you tapped, set it up. You tap a passkey that
            holds a copy first, then the passkey to set up.
          </p>
          <div className={actions}>
            <button
              disabled={!isHydrated || setup.isPending || holders?.length === 0}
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

              // the field is emptied as it is submitted, so the code shows no longer than you type it
              const input = codeInput.current;

              typedCode.current?.fill(0);
              typedCode.current = parseRecoveryCode(input?.value ?? '');

              if (input !== null) {
                input.value = '';
              }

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

// Which passkeys open a locked entry, said only once the list has loaded
function describeHolders(holders: readonly string[] | null, isFailed: boolean): string {
  if (holders === null) {
    return isFailed
      ? 'The list of your passkeys did not load, so this page cannot say which ones hold a copy. Reload to see them.'
      : 'Checking which of your passkeys hold a copy…';
  }

  return holders.length === 0
    ? 'No passkey holds a copy now.'
    : `Try again with a passkey that holds a copy: ${holders.join(', ')}.`;
}
