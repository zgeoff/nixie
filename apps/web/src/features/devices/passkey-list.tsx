import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PasskeyRow } from './passkey-row.tsx';

type Passkey = OutputOf<'devices.list-passkeys'>[number];

// The page of locked secrets, which also adds a passkey with a tap of one you have.
const LOCKS_PATH = '/locked-secrets';

// Your passkeys, the removed ones last, and the way to add one.
export function PasskeyList(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const modules = useWebModules();
  const listed = useQuery(buildOperationQuery(nixie, 'devices.list-passkeys', {}));

  const hasLocksPage = modules.some(
    (module) => module.needs?.includes('vault.set-up-lock') === true,
  );

  // the dialog says what goes wrong, so only its end counts here
  const add = useMutation({
    mutationFn: () => nixie.passkeys.request(),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.list-passkeys') }),
  });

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
          The passkeys did not load. {describeCallError(listed.error)}{' '}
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
          {[...live, ...removed].map((passkey: Passkey) => (
            <PasskeyRow hasLocksPage={hasLocksPage} key={passkey.passkeyID} passkey={passkey} />
          ))}
        </ul>
      )}
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={add.isPending}
          onClick={() => {
            add.mutate();
          }}
          type="button"
        >
          Add a passkey
        </button>
        {hasLocksPage && live.length > 0 ? (
          <Link className={pageStyles.link} to={LOCKS_PATH}>
            Add one with a passkey you have
          </Link>
        ) : null}
      </div>
    </>
  );
}
