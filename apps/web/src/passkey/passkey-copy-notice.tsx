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
const done = 'The new passkey now holds a copy of the vault lock key, so it opens locked entries.';

// Says that the passkey just added cannot open locked vault entries yet, and offers to set it up.
// The list says whether the new passkey holds a copy. While the list has no row for the new
// passkey, the notice goes by what the add itself knows.
export function PasskeyCopyNotice(props: PasskeyCopyNoticeProps): ReactNode {
  const nixie = useNixieClient();
  const [isSetUp, setIsSetUp] = useState(false);

  const list = useQuery({
    ...nixie.queryUtils.passkeys.list.queryOptions(),
    staleTime: routeDataStaleTimeMs,
  });

  const live = (list.data?.passkeys ?? []).filter((passkey) => passkey.revokedAt === null);
  const row = live.find((passkey) => passkey.passkeyID === props.added.passkeyID);

  // a lock key pair exists exactly while a live passkey holds a copy of it
  const isMissing =
    row === undefined
      ? props.added.isCopyMissing
      : !row.hasLockCopy && live.some((passkey) => passkey.hasLockCopy);

  if (props.added.isPRFMissing) {
    return (
      <p className={frame} role="alert">
        The new passkey returned no PRF output, so it can never open a locked vault entry. It
        approves everything else. Open locked entries with a passkey that holds a copy of the vault
        lock key.
      </p>
    );
  }

  // the list shows the copy as saved, so the setup has nothing left to offer
  if (row?.hasLockCopy === true) {
    return isSetUp ? (
      <p className={frame} role="status">
        {done}
      </p>
    ) : null;
  }

  if (!isMissing && !isSetUp) {
    return null;
  }

  return (
    <div className={frame}>
      {isSetUp ? null : (
        <p role="alert">
          The new passkey holds no copy of the vault lock key yet, so it cannot open a locked vault
          entry. It approves everything else.
        </p>
      )}
      <LockSetupActions
        credentialID={props.added.credentialID}
        done={done}
        hasNoHolder={false}
        onSetUp={() => {
          setIsSetUp(true);
        }}
        intro="To set the new passkey up, tap a passkey that holds a copy first, then the new passkey. With no such passkey at hand, type the recovery code, then tap the new passkey."
      />
    </div>
  );
}
