import {
  Empty,
  List,
  Loading,
  Page,
  PageHeader,
  Pressable,
  SearchField,
  SearchToolbar,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddAgent } from './add-agent.tsx';
import { AgentDirectoryContext } from './agent-directory-context.ts';
import { AgentRow } from './agent-row.tsx';
import type { AgentSources, ListedAgent } from './types.ts';
import { useAgentSource } from './use-agent-source.ts';

interface AgentsPageProps {
  readonly sources?: AgentSources;
}

export function AgentsPage(props: AgentsPageProps): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'agents.list', {}));
  const [isAdding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const agents = listed.data;
  const roster = agents?.agents ?? [];
  const sources = props.sources ?? {};
  const modules = useWebModules();
  const model = useAgentSource(sources.model);
  const offered = model.installed ? model.query.data : null;

  const defaultModel =
    offered === null || offered === undefined ? 'Default' : `Default (${offered})`;

  const instructionsPage = modules.some(
    (module) => module.nav?.some((entry) => entry.to === sources.instructionsPage) === true,
  )
    ? sources.instructionsPage
    : undefined;

  const directory = { sources, tools: agents?.availableTools, defaultModel, instructionsPage };
  const query = search.trim().toLowerCase();

  const matches = new Set(
    roster.filter((agent) =>
      [agent.name ?? 'Unnamed agent', agent.model ?? defaultModel].some((word) =>
        word.toLowerCase().includes(query),
      ),
    ),
  );

  return (
    <AgentDirectoryContext value={directory}>
      <Page>
        <PageHeader
          actions={
            agents === undefined ? null : (
              <Pressable
                icon="add"
                kind="sky"
                label="Add an agent"
                onClick={() => {
                  setAdding(true);
                }}
                size="medium"
              />
            )
          }
          title="Agents"
        />
        {listed.isPending ? <Loading>Loading agents…</Loading> : null}
        <ReadProblem read={listed}>The agents did not load.</ReadProblem>
        {model.installed && agents !== undefined ? (
          <ReadProblem read={model.query}>The default model did not load.</ReadProblem>
        ) : null}
        {agents === undefined ? null : (
          <>
            {isAdding ? (
              <AddAgent
                agents={agents}
                onClose={() => {
                  setAdding(false);
                }}
              />
            ) : null}
            {roster.length === 0 ? (
              <Empty title="No agents yet">Add one to start a conversation.</Empty>
            ) : null}
            {roster.length > 1 || search !== '' ? (
              <SearchToolbar
                isSticky
                search={
                  <SearchField
                    label="Find an agent"
                    onSearch={setSearch}
                    placeholder="Search by name or model"
                    words={search}
                  />
                }
              />
            ) : null}
            {matches.size === 0 && query !== '' ? (
              <Empty isSearch>No agents match your search.</Empty>
            ) : null}
            <List aria-label="Agents">
              {roster
                .toSorted(
                  (left, right) =>
                    pickAgentRank(left, agents.defaultAgentID) -
                    pickAgentRank(right, agents.defaultAgentID),
                )
                .map((agent) => (
                  <AgentRow
                    agent={agent}
                    defaultAgentID={agents.defaultAgentID}
                    key={agent.agentID}
                    matches={matches.has(agent)}
                  />
                ))}
            </List>
          </>
        )}
      </Page>
    </AgentDirectoryContext>
  );
}

function pickAgentRank(agent: ListedAgent, defaultID: string | null): number {
  if (agent.state === 'active') {
    return agent.agentID === defaultID ? 0 : 1;
  }

  return agent.state === 'held' ? 2 : 3;
}
