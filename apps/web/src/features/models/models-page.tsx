import { Link, useMatchRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AccountList } from './account-list.tsx';
import { ChosenModels } from './chosen-models.tsx';
import { ProviderRow } from './provider-row.tsx';
import { RequestCopies } from './request-copies.tsx';
import { useAccountReads } from './use-account-reads.ts';

// Where the user connects the places that run models, and chooses what runs on them.
export function ModelsPage(): ReactNode {
  const matchRoute = useMatchRoute();
  const isProvidersPage = Boolean(matchRoute({ to: '/model-providers' }));
  const read = useAccountReads();
  const models = read.data;

  const needsSetup =
    models?.conversation.choice === null &&
    models.providers.some((provider) => provider.connect !== 'none') &&
    !models.connections.some((account) => account.state === 'connected') &&
    !models.providers.some((provider) => provider.connect === 'none');

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>{isProvidersPage ? 'Model providers' : 'Models'}</h1>
        {isProvidersPage ? (
          <BackLink to="/models" label="Back to models" />
        ) : (
          <Link className={pageStyles.sectionLink} to="/model-providers">
            Model providers
          </Link>
        )}
      </div>
      {read.isPending ? <p className={pageStyles.muted}>Loading the models…</p> : null}
      {read.isError ? (
        <p role="alert">
          The models did not load. {describeRequestError(read.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {models === undefined ? null : (
        <>
          {models.issues.map((issue) => (
            <p key={issue} role="alert">
              {issue}
            </p>
          ))}
          {models.providers.length === 0 ? <p>No model providers are available.</p> : null}
          <AccountList models={models} />
          {isProvidersPage ? (
            <ul aria-label="Providers" className={pageStyles.stack}>
              {models.providers.map((provider) => (
                <ProviderRow key={provider.id} provider={provider} accounts={models.connections} />
              ))}
            </ul>
          ) : (
            <>
              {needsSetup ? (
                <p>
                  Open Model providers to connect one, then choose a model for your conversation.
                </p>
              ) : null}
              <ChosenModels models={models} />
              {models.copies === null ? null : <RequestCopies copies={models.copies} />}
            </>
          )}
        </>
      )}
    </main>
  );
}
