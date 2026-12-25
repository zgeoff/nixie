import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ChosenModels } from './chosen-models.tsx';
import { collectShownProviders } from './collect-shown-providers.ts';
import { ProviderRow } from './provider-row.tsx';
import { RequestCopies } from './request-copies.tsx';
import type { ModelsRead } from './types.ts';

const SIGN_IN_READ_MS = 10_000;

// Where the user connects the places that run models, and chooses what runs on them.
export function ModelsPage(): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'models.read', {}),

    // A rule that starts to keep nixie from the provider sends no event.
    refetchInterval: (query) => (isSigningIn(query.state.data) ? SIGN_IN_READ_MS : false),
  });

  const models = read.data;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Models</h1>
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
          <section aria-labelledby="models-providers" className={pageStyles.stack}>
            <h2 className={pageStyles.subheading} id="models-providers">
              Providers
            </h2>
            <ul className={pageStyles.list}>
              {collectShownProviders(models.providers).map((provider) => (
                <ProviderRow key={provider.id} provider={provider} />
              ))}
            </ul>
          </section>
          <ChosenModels models={models} />
          {models.copies === null ? null : <RequestCopies copies={models.copies} />}
        </>
      )}
    </main>
  );
}

function isSigningIn(models: ModelsRead | undefined): boolean {
  return models?.providers.some((provider) => provider.signIn?.state === 'waiting') ?? false;
}
