import { Empty, List, Loading, Page, PageHeader, Pressable } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ServerForm } from './server-form.tsx';
import { ServerRow } from './server-row.tsx';

// Where the user connects outside tool servers, signs in to them and sees what each one offers.
export function ServersPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'mcp.list-servers', {}));
  const [adding, setAdding] = useState(false);
  const listed = read.data;

  return (
    <Page>
      <PageHeader
        actions={
          listed === undefined ? null : (
            <Pressable
              kind="sky"
              size="medium"
              icon="add"
              label="Connect a server"
              aria-haspopup="dialog"
              onClick={() => {
                setAdding(true);
              }}
            />
          )
        }
        facts="Connect only MCP servers you trust. Each server reports which tools are read-only."
        title="Servers"
      />
      {read.isPending ? <Loading>Loading the servers…</Loading> : null}
      <ReadProblem read={read}>The servers did not load.</ReadProblem>
      {listed === undefined ? null : (
        <>
          {listed.servers.length === 0 ? (
            <Empty>No server is connected.</Empty>
          ) : (
            <List aria-label="Servers">
              {listed.servers.map((server) => (
                <ServerRow
                  key={server.name}
                  returnURL={listed.returnURL}
                  server={server}
                  isOnly={listed.servers.length === 1}
                />
              ))}
            </List>
          )}
          {adding ? (
            <ServerForm
              onClose={() => {
                setAdding(false);
              }}
              returnURL={listed.returnURL}
              server={null}
            />
          ) : null}
        </>
      )}
    </Page>
  );
}
