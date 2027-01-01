import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddAgent } from './add-agent.tsx';
import { AgentRow } from './agent-row.tsx';
import type { ListedAgent } from './types.ts';

export function AgentsPage(): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'agents.list', {}));
  const [isAdding, setAdding] = useState(false);
  const add = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);
  const [search, setSearch] = useState('');
  const agents = listed.data;
  const original = agents?.agents.find((agent) => agent.isOriginal && agent.state === 'active');
  const availableTools = original?.tools ?? [];
  const roster = agents?.agents ?? [];
  const query = search.trim().toLowerCase();

  const matches = new Set(
    roster.filter((agent) =>
      [agent.name ?? 'Unnamed agent', agent.model ?? ''].some((word) =>
        word.toLowerCase().includes(query),
      ),
    ),
  );

  useLayoutEffect(() => {
    if (wasAdding.current && !isAdding) {
      add.current?.focus();
    }

    wasAdding.current = isAdding;
  }, [isAdding]);

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Agents</h1>
        {agents !== undefined && !isAdding ? (
          <Pressable
            ref={add}
            icon="add"
            kind="sky"
            size="medium"
            label="Add an agent"
            onClick={() => {
              setSearch('');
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
          <Pressable
            kind="plain"
            size="small"
            label="Try again"
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          />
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
          {roster.length === 0 && !isAdding ? (
            <p>You have no agents yet. Add one to start a conversation.</p>
          ) : null}
          {!isAdding && (roster.length > 1 || search !== '') ? (
            <SearchField
              label="Find an agent"
              placeholder="Search by name or model"
              words={search}
              onSearch={setSearch}
            />
          ) : null}
          {matches.size === 0 && query !== '' ? (
            <p role="status">No agents match your search.</p>
          ) : null}
          {roster.length === 0 ? null : (
            <ul aria-label="Agents" className={pageStyles.list}>
              {roster
                .toSorted(
                  (left, right) =>
                    pickAgentRank(left, agents.defaultAgentID) -
                    pickAgentRank(right, agents.defaultAgentID),
                )
                .map((agent) => (
                  <AgentRow
                    agent={agent}
                    availableTools={availableTools}
                    defaultAgentID={agents.defaultAgentID}
                    key={agent.agentID}
                    matches={matches.has(agent)}
                  />
                ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}

function pickAgentRank(agent: ListedAgent, defaultID: string | null): number {
  if (agent.state === 'active') {
    return agent.agentID === defaultID ? 0 : 1;
  }

  return agent.state === 'held' ? 2 : 3;
}
