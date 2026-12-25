import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ConnectForm } from './connect-form.tsx';
import { ConnectedNumber } from './connected-number.tsx';

// The assistant's own phone number: the form that connects one, or the one that is connected.
export function TextsPage(): ReactNode {
  const nixie = useNixieClient();
  const connected = useQuery(buildOperationQuery(nixie, 'texts.read-number', {}));

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Texts</h1>
      <p className={pageStyles.muted}>
        The assistant sends and reads texts with a phone number of its own. A text to a number you
        don't know asks you first.
      </p>
      {connected.isPending ? <p className={pageStyles.muted}>Loading the number…</p> : null}
      {connected.isError ? (
        <p role="alert">
          The number did not load. {describeRequestError(connected.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void connected.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {connected.data === null ? <ConnectForm /> : null}
      {connected.data ? <ConnectedNumber number={connected.data.number} /> : null}
    </main>
  );
}
