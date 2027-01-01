import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddAgent } from './add-agent.tsx';
import { AgentRow } from './agent-row.tsx';

export function AgentsPage(): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'agents.list', {}));
  const [isAdding, setAdding] = useState(false);
  const agents = listed.data;
  const original = agents?.agents.find((agent) => agent.isOriginal && agent.state === 'active');
  const availableTools = original?.tools ?? [];

  return (
    <main className={pageStyles.page}>
      <div
        className={css({
          alignItems: 'center',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '3',
          justifyContent: 'space-between',
        })}
      >
        <h1 className={pageStyles.heading}>Agents</h1>
        {agents !== undefined && !isAdding ? (
          <Pressable
            kind="sky"
            size="large"
            label="Add an agent"
            onClick={() => {
              setAdding(true);
            }}
            type="button"
          />
        ) : null}
      </div>
      {listed.isPending ? <p role="status">Loading agents…</p> : null}
      {listed.isError ? (
        <p role="alert">
          Couldn’t load agents. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Try again
          </button>
        </p>
      ) : null}
      {agents === undefined ? null : (
        <>
          {isAdding ? (
            <AddAgent
              agents={agents}
              availableTools={availableTools}
              onClose={() => {
                setAdding(false);
              }}
            />
          ) : null}
          {agents.agents.length === 0 ? (
            <p>You have no agents yet.</p>
          ) : (
            <ul aria-label="Agents" className={pageStyles.list}>
              {agents.agents.map((agent) => (
                <AgentRow
                  agent={agent}
                  availableTools={availableTools}
                  defaultAgentID={agents.defaultAgentID}
                  key={agent.agentID}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}
