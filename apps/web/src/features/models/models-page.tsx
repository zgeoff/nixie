import { useQuery } from '@tanstack/react-query';
import { Link, useMatchRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ChosenModels } from './chosen-models.tsx';
import { collectShownProviders } from './collect-shown-providers.ts';
import { pickReadInterval } from './pick-read-interval.ts';
import { ProviderRow } from './provider-row.tsx';
import { RequestCopies } from './request-copies.tsx';

// Where the user connects the places that run models, and chooses what runs on them.
export function ModelsPage(): ReactNode {
  const matchRoute = useMatchRoute();
  const isProvidersPage = Boolean(matchRoute({ to: '/model-providers' }));
  const nixie = useNixieClient();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'models.read', {}),

    // No event says that a rule starts to keep nixie from the provider, or that the copies ended.
    refetchInterval: (query) => pickReadInterval(query.state),
  });

  const models = read.data;

  const needsSetup =
    models?.conversation.choice === null &&
    models.providers.some((provider) => provider.connect !== 'none') &&
    !models.providers.some((provider) => provider.state === 'connected');

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>{isProvidersPage ? 'Model providers' : 'Models'}</h1>
        {isProvidersPage ? (
          <Link className={pageStyles.link} to="/models">
            Back to models
          </Link>
        ) : (
          <Link className={pageStyles.link} to="/model-providers">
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
          {isProvidersPage ? (
            <ul aria-label="Providers" className={pageStyles.list}>
              {collectShownProviders(models.providers).map((provider) => (
                <ProviderRow key={provider.id} provider={provider} />
              ))}
            </ul>
          ) : (
            <>
              {needsSetup ? (
                <p>
                  To get started,{' '}
                  <Link className={pageStyles.link} to="/model-providers">
                    connect a provider
                  </Link>{' '}
                  and then choose a model for your conversation.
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
