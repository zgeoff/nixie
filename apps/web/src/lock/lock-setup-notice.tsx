import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import type { LockCopyReason } from './lock-copy-error';
import { LockSetupActions } from './lock-setup-actions';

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

// Says that the tapped passkey cannot open a locked entry, names the passkeys that can, and offers
// to set the tapped one up: with a tap from a passkey that holds a copy, or with the recovery code.
export function LockSetupNotice(props: LockSetupNoticeProps): ReactNode {
  const nixie = useNixieClient();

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

  return (
    <div className={frame}>
      <p role="alert">
        {reasons[props.reason]} {describeHolders(holders, passkeys.isError || passkeys.isPaused)}
      </p>
      {props.reason === 'no_prf' ? null : (
        <LockSetupActions
          credentialID={props.credentialID}
          done="That passkey now holds a copy of the vault lock key. Try again, and tap it."
          hasNoHolder={holders?.length === 0}
          intro="To open locked entries with the passkey you tapped, set it up. You tap a passkey that holds a copy first, then the passkey to set up."
        />
      )}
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
