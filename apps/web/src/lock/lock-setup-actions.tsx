import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeLockSetupError } from './describe-lock-setup-error';
import { LockSetupError } from './lock-setup-error';
import { parseRecoveryCode } from './parse-recovery-code';
import { writePasskeySetup } from './write-passkey-setup';

export interface LockSetupActionsProps {
  // the credential of the passkey that the setup gives a copy
  readonly credentialID: string;

  // true once the list of passkeys shows that none holds a copy, so no first tap could work
  readonly hasNoHolder: boolean;

  // what the setup takes, said above its controls
  readonly intro: string;

  // what to say once the passkey holds its copy
  readonly done: string;

  // runs once the passkey holds its copy, for a caller that cannot wait for the list to say so
  readonly onSetUp?: () => void;
}

const actions = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '2' });

// Sets one passkey up to open locked entries: with a tap from a passkey that holds a copy of the
// vault lock key, or with the recovery code, and then a tap of the passkey itself.
export function LockSetupActions(props: LockSetupActionsProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const codeInput = useRef<HTMLInputElement>(null);
  const typedCode = useRef<Uint8Array<ArrayBuffer> | null>(null);

  // The form hands the recovery code over as bytes in a ref when it is submitted, so the code sits
  // in no state and no cache. The setup runs at once whatever the network, because one that waited
  // for a connection would keep those bytes until it ran.
  const setup = useMutation({
    networkMode: 'always',
    mutationFn: async (kind: 'passkey' | 'recovery_code') => {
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
    onSuccess: () => {
      props.onSetUp?.();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.passkeys.key() }),
  });

  return (
    <>
      {setup.isSuccess ? null : (
        <>
          <p>{props.intro}</p>
          <div className={actions}>
            <button
              disabled={!isHydrated || setup.isPending || props.hasNoHolder}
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
      {setup.isSuccess ? <p role="status">{props.done}</p> : null}
      {setup.isError ? <p role="alert">{describeLockSetupError(setup.error)}</p> : null}
    </>
  );
}
