import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { routeDataStaleTimeMs } from '../conversation/read-route-session';
import { LockSetupActions } from '../lock/lock-setup-actions';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import type { AddedPasskey } from './write-passkey-add';

export interface PasskeyCopyNoticeProps {
  // the passkey that the form just added
  readonly added: AddedPasskey;
}

const frame = css({ display: 'flex', flexDirection: 'column', gap: '2', maxWidth: 'md' });

// Says that the passkey just added cannot open locked vault entries yet, and offers to set it up.
// The list says whether the new passkey holds a copy. While the list has no row for the new
// passkey, the notice goes by what the add itself knows.
export function PasskeyCopyNotice(props: PasskeyCopyNoticeProps): ReactNode {
  const nixie = useNixieClient();
  const [hasBeenMissing, setHasBeenMissing] = useState(false);
  const [isSetUp, setIsSetUp] = useState(false);

  const list = useQuery({
    ...nixie.queryUtils.passkeys.list.queryOptions(),
    staleTime: routeDataStaleTimeMs,
  });

  const live = (list.data?.passkeys ?? []).filter((passkey) => passkey.revokedAt === null);
  const row = live.find((passkey) => passkey.passkeyID === props.added.passkeyID);

  // a lock key pair exists exactly while a live passkey holds a copy of it
  const isListedMissing =
    row === undefined
      ? props.added.copy === 'missing'
      : !row.hasLockCopy && live.some((passkey) => passkey.hasLockCopy);

  const isMissing = isListedMissing && !isSetUp;

  // the server can drop a copy that the add sent, and only the list says whether it did
  const isUnchecked = row === undefined && props.added.copy === 'sent' && list.isError && !isSetUp;

  // the setup stays on the page once it has shown, so it can say that it worked
  if ((isMissing || isUnchecked) && !hasBeenMissing) {
    setHasBeenMissing(true);
  }

  if (props.added.isPRFMissing) {
    return (
      <p className={frame} role="alert">
        The new passkey returned no PRF output, so it can never open a locked vault entry. It
        approves everything else. Open locked entries with a passkey that holds a copy of the vault
        lock key.
      </p>
    );
  }

  if (!hasBeenMissing) {
    return null;
  }

  return (
    <div className={frame}>
      {isMissing ? (
        <p role="alert">
          The new passkey holds no copy of the vault lock key yet, so it cannot open a locked vault
          entry. It approves everything else.
        </p>
      ) : null}
      {isUnchecked ? (
        <p role="alert">
          nixie could not check whether the new passkey holds a copy of the vault lock key. Without
          a copy, it cannot open a locked vault entry. Reload the page to see the list of passkeys,
          or set the new passkey up here.
        </p>
      ) : null}
      <LockSetupActions
        credentialID={props.added.credentialID}
        done="The new passkey now holds a copy of the vault lock key, so it opens locked entries."
        hasNoHolder={false}
        onSetUp={() => {
          setIsSetUp(true);
        }}
        intro="To set the new passkey up, tap a passkey that holds a copy first, then the new passkey. With no such passkey at hand, type the recovery code, then tap the new passkey."
      />
    </div>
  );
}
