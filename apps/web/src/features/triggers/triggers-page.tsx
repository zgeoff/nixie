import {
  Empty,
  List,
  Loading,
  Page,
  PageHeader,
  SearchField,
  SearchToolbar,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TriggerRow } from './trigger-row.tsx';
import { useAgentNames } from './use-agent-names.ts';

// Every trigger that stands. You set and change them in the conversation, and stop one here.
export function TriggersPage(): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'threads.list-waits', {}));
  const agents = useAgentNames();
  const triggers = listed.data ?? [];
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();

  const rows = triggers.map((trigger) => {
    const name = trigger.note ?? trigger.waitsFor ?? trigger.on;

    const wakes =
      trigger.agentID === null
        ? 'all agents'
        : (agents.names.get(trigger.agentID) ??
          (agents.isLoaded ? 'an agent that no longer exists' : 'an agent'));

    return {
      trigger,
      name,
      wakes,
      words: [name, trigger.on, trigger.waitsFor ?? '', wakes, trigger.setBy],
    };
  });

  const matches = new Set(
    rows.filter((row) => row.words.some((word) => word.toLowerCase().includes(query))),
  );

  return (
    <Page>
      <PageHeader
        facts={
          triggers.length === 0
            ? null
            : `Times in ${new Intl.DateTimeFormat().resolvedOptions().timeZone} unless marked otherwise.`
        }
        title="Triggers"
      />
      {triggers.length > 1 || search !== '' ? (
        <SearchToolbar
          isSticky
          search={
            <SearchField
              label="Find a trigger"
              onSearch={setSearch}
              placeholder="Search notes, names or conditions"
              words={search}
            />
          }
        />
      ) : null}
      {listed.isPending ? <Loading>Loading the triggers…</Loading> : null}
      <ReadProblem read={listed}>The triggers did not load.</ReadProblem>
      {listed.data?.length === 0 ? (
        <Empty title="No trigger is set.">Ask an agent in a thread to set one there.</Empty>
      ) : null}
      {triggers.length > 0 && matches.size === 0 ? (
        <Empty isSearch>No triggers match your search.</Empty>
      ) : null}
      <List aria-label="Triggers">
        {rows.map((row) => (
          <TriggerRow
            key={row.trigger.triggerID}
            matches={matches.has(row)}
            name={row.name}
            trigger={row.trigger}
            wakes={row.wakes}
          />
        ))}
      </List>
    </Page>
  );
}
