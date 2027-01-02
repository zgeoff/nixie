import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ServerForm } from './server-form.tsx';
import { ServerRow } from './server-row.tsx';
import type { ServersRead } from './types.ts';

// Where the user connects outside tool servers, signs in to them and sees what each one offers.
export function ServersPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'mcp.list-servers', {}));
  const [adding, setAdding] = useState<'initial' | 'open' | 'closed'>('initial');
  const isEmpty = read.data?.servers.length === 0;

  return (
    <main className={pageStyles.page}>
      <header className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Servers</h1>
        {read.data !== undefined && !isEmpty && adding !== 'open' ? (
          <Pressable
            kind="sky"
            size="medium"
            icon="add"
            label="Connect a server"
            autoFocus={adding === 'closed'}
            onClick={() => {
              setAdding('open');
            }}
          />
        ) : null}
      </header>
      <p className={pageStyles.muted}>
        Connect only MCP servers you trust. Your agents can use their tools, and nixie relies on
        each server to say which tools only read data.
      </p>
      {read.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the servers…
        </p>
      ) : null}
      {read.isError ? (
        <p role="alert">
          The servers did not load. {describeRequestError(read.error)}{' '}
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
      {isEmpty ? <p>No server is connected.</p> : null}
      {read.data !== undefined && (isEmpty || adding === 'open') ? (
        <ServerForm
          canCancel={!isEmpty}
          onEdit={() => {
            setAdding('open');
          }}
          onClose={() => {
            setAdding('closed');
          }}
          returnURL={read.data.returnURL}
          server={null}
        />
      ) : null}
      {read.data !== undefined && !isEmpty ? <ShownServers read={read.data} /> : null}
    </main>
  );
}

interface ShownServersProps {
  readonly read: ServersRead;
}

function ShownServers(props: ShownServersProps): ReactNode {
  const read = props.read;

  return (
    <ul aria-label="Servers" className={pageStyles.list}>
      {read.servers.map((server) => (
        <ServerRow
          key={server.name}
          returnURL={read.returnURL}
          server={server}
          isOnly={read.servers.length === 1}
        />
      ))}
    </ul>
  );
}
