import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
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

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Servers</h1>
      <p className={pageStyles.muted}>
        The assistant and its tasks can use the tools of each server here. nixie believes what a
        server says about its tools, so connect only one that you trust.
      </p>
      {read.isPending ? <p className={pageStyles.muted}>Loading the servers…</p> : null}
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
      {read.data === undefined ? null : <ShownServers read={read.data} />}
    </main>
  );
}

interface ShownServersProps {
  readonly read: ServersRead;
}

function ShownServers(props: ShownServersProps): ReactNode {
  const read = props.read;
  const [isOpen, setOpen] = useState(false);
  const isEmpty = read.servers.length === 0;

  const closeForm = () => {
    setOpen(false);
  };

  return (
    <>
      {isEmpty ? (
        <p>No server is connected.</p>
      ) : (
        <ul className={pageStyles.list}>
          {read.servers.map((server) => (
            <ServerRow key={server.name} returnURL={read.returnURL} server={server} />
          ))}
        </ul>
      )}
      {isOpen || isEmpty ? (
        <ServerForm onClose={isEmpty ? null : closeForm} returnURL={read.returnURL} server={null} />
      ) : (
        <button
          className={pageStyles.button}
          onClick={() => {
            setOpen(true);
          }}
          type="button"
        >
          Connect a server
        </button>
      )}
    </>
  );
}
