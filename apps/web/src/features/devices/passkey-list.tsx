import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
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
      <p>
        A passkey proves that you are there when something matters, and it opens a browser you
        locked.
      </p>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the passkeys…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The passkeys did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && live.length === 0 ? (
        <p className={pageStyles.muted}>You have no passkey yet.</p>
      ) : null}
      {passkeys.length === 0 ? null : (
        <ul aria-label="Passkeys" className={pageStyles.list}>
          {[...live, ...removed].map((passkey) => (
            <PasskeyRow key={passkey.passkeyID} passkey={passkey} />
          ))}
        </ul>
      )}
      {listed.isPending ? null : (
        <>
          <h2 className={pageStyles.subheading}>Add a passkey</h2>
          <PasskeyAddForm hasLivePasskey={live.length > 0} />
        </>
      )}
    </>
  );
}
