import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ConnectionHeading } from '../../system/design/connection-heading/connection-heading.tsx';
import { Icon } from '../../system/design/icon/icon.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { SearchKeyForm } from './search-key-form.tsx';

// The key that nixie searches the web with.
export function WebSearchPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'web.connection', {}));
  const connection = read.data;

  return (
    <main className={pageStyles.page}>
      <ConnectionHeading
        title="Web search"
        needsSetup={
          connection === undefined
            ? undefined
            : !connection.isConnected || connection.fingerprint === null
        }
      >
        <Icon name="search" size="26" />
      </ConnectionHeading>
      {read.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the search key…
        </p>
      ) : null}
      {read.isError ? (
        <p role="alert">
          The search key did not load. {describeRequestError(read.error)}{' '}
          <Pressable
            label="Load it again"
            kind="plain"
            size="medium"
            onClick={() => {
              void read.refetch();
            }}
          />
        </p>
      ) : null}
      {connection === undefined ? null : (
        <div className={pageStyles.stack}>
          <div className={pageStyles.actions}>
            <h2 className={pageStyles.subheading}>{connection.provider}</h2>
            {connection.isConnected && connection.fingerprint !== null ? (
              <span className={pageStyles.muted}>Key saved</span>
            ) : null}
          </div>
          {connection.isConnected && connection.fingerprint === null ? (
            <p role="alert">nixie can't open its key for {connection.provider}. Paste it again.</p>
          ) : null}
          {connection.isConnected && connection.fingerprint !== null ? (
            <p>
              Key fingerprint{' '}
              <strong className={css({ fontVariantNumeric: 'tabular-nums' })}>
                {connection.fingerprint}
              </strong>
            </p>
          ) : null}
          {connection.isConnected ? null : (
            <p className={css({ textStyle: 'lead' })}>
              Save your {connection.provider} API key so the assistant can search the web.
            </p>
          )}
          <p className={css({ textStyle: 'reason', maxWidth: '65ch' })}>
            The assistant sends your searches to {connection.provider}. Each search costs money.
          </p>
          <SearchKeyForm connection={connection} />
        </div>
      )}
    </main>
  );
}
