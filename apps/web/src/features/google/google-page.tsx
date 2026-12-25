import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AccountList } from './account-list.tsx';
import { ClientSection } from './client-section.tsx';
import { SetupSteps } from './setup-steps.tsx';

// Your Google accounts, and the steps in Google's console until a client is set. Google sends you
// back here once you signed in.
export function GooglePage(): ReactNode {
  const nixie = useNixieClient();
  const setup = useQuery(buildOperationQuery(nixie, 'google.read-setup', {}));
  const listed = useQuery(buildOperationQuery(nixie, 'google.list-accounts', {}));
  const hasNoAddress = setup.isSuccess && setup.data.returnURL === null;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Google</h1>
      <p className={pageStyles.muted}>
        Connect a Google account, and the assistant can work in its Gmail, Calendar and Drive.
      </p>
      {hasNoAddress ? (
        <p role="alert">
          nixie has no web address that Google could send your browser back to, so you can't connect
          an account. Set NIXIE_ORIGIN to the https address your browser opens, then start nixie
          again.
        </p>
      ) : null}
      <h2 className={pageStyles.subheading}>Your accounts</h2>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the accounts…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The accounts did not load. {describeRequestError(listed.error)}{' '}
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
      {listed.data === undefined ? null : <AccountList listed={listed.data} />}
      <h2 className={pageStyles.subheading}>Your Google client</h2>
      {setup.isPending ? <p className={pageStyles.muted}>Loading the setup…</p> : null}
      {setup.isError ? (
        <p role="alert">
          The setup did not load. {describeRequestError(setup.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void setup.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {setup.data?.clientID === null ? <SetupSteps setup={setup.data} /> : null}
      {typeof setup.data?.clientID === 'string' ? (
        <ClientSection clientID={setup.data.clientID} setup={setup.data} />
      ) : null}
    </main>
  );
}
