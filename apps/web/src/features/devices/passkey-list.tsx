import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Ground } from '../../system/design/ground/ground.tsx';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PasskeyAddForm } from './passkey-add-form.tsx';
import { PasskeyRow } from './passkey-row.tsx';

// Your passkeys, the removed ones last, and the form that adds one. The form waits for the list, so
// its button never moves under your finger.
export function PasskeyList(): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'devices.list-passkeys', {}));
  const passkeys = listed.data ?? [];
  const live = passkeys.filter((passkey) => passkey.endedAtMs === null);
  const removed = passkeys.filter((passkey) => passkey.endedAtMs !== null);

  return (
    <>
      <p>Use a passkey to unlock this browser and approve actions when nixie asks.</p>
      {listed.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the passkeys…
        </p>
      ) : null}
      {listed.isError ? (
        <p role="alert">
          The passkeys did not load. {describeRequestError(listed.error)}{' '}
          <Pressable
            kind="plain"
            size="medium"
            label="Load them again"
            disabled={listed.isFetching}
            onClick={() => {
              void listed.refetch();
            }}
          />
        </p>
      ) : null}
      {listed.isSuccess && live.length === 0 ? (
        <p className={pageStyles.muted}>
          {removed.length === 0 ? 'You have no passkey yet.' : 'You have no active passkeys.'}
        </p>
      ) : null}
      {live.length === 0 ? null : (
        <div>
          <ListHeading title="Active" detail={live.length} />
          <ul aria-label="Passkeys" className={pageStyles.list}>
            {live.map((passkey) => (
              <PasskeyRow key={passkey.passkeyID} passkey={passkey} isLast={live.length === 1} />
            ))}
          </ul>
        </div>
      )}
      {removed.length === 0 ? null : (
        <Disclosure label="Removed passkeys" detail={removed.length}>
          <ul aria-label="Removed passkeys" className={pageStyles.list}>
            {removed.map((passkey) => (
              <PasskeyRow key={passkey.passkeyID} passkey={passkey} isLast={false} />
            ))}
          </ul>
        </Disclosure>
      )}
      {listed.data === undefined ? null : (
        <>
          <Ground />
          <h2 className={pageStyles.subheading}>Add a passkey</h2>
          <PasskeyAddForm hasLivePasskey={live.length > 0} />
        </>
      )}
    </>
  );
}
