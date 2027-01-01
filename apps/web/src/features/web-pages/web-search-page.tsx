import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { RemoveKeyControl } from './remove-key-control.tsx';
import { SearchKeyForm } from './search-key-form.tsx';
import type { Connection } from './types.ts';

// The key that nixie searches the web with.
export function WebSearchPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'web.connection', {}));
  const connection = read.data;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Web search</h1>
      {read.isPending ? <p className={pageStyles.muted}>Loading the search key…</p> : null}
      {read.isError ? (
        <p role="alert">
          The search key did not load. {describeRequestError(read.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {connection === undefined ? null : (
        <div className={pageStyles.stack}>
          <ListHeading
            title={connection.provider}
            detail={
              connection.isConnected && connection.fingerprint !== null ? 'Key saved' : undefined
            }
          />
          <p className={pageStyles.muted}>{describeConnection(connection)}</p>
          <SearchKeyForm connection={connection} />
          {connection.isConnected ? <RemoveKeyControl connection={connection} /> : null}
        </div>
      )}
    </main>
  );
}

function describeConnection(connection: Connection): string {
  if (!connection.isConnected) {
    return `nixie searches the web through ${connection.provider}, which needs a key of yours. Each search costs money.`;
  }

  return connection.fingerprint === null
    ? `nixie can't open its key for ${connection.provider}. Paste it again.`
    : `nixie searches the web through ${connection.provider}, with the key ${connection.fingerprint}.`;
}
