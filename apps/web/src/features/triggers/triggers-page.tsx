import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TriggerRow } from './trigger-row.tsx';
import { useAgentNames } from './use-agent-names.ts';

// Every trigger that stands. You set and change them in the conversation, and stop one here.
export function TriggersPage(): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'threads.list-waits', {}));
  const agentNames = useAgentNames();
  const triggers = listed.data ?? [];
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();

  const rows = triggers.map((trigger) => {
    if (trigger.on === null) {
      const name = 'A start from before the upgrade';

      return { trigger, name, wakes: null, words: [name, 'Held', trigger.heldReason] };
    }

    const name = trigger.note ?? trigger.waitsFor ?? trigger.on;

    const wakes =
      trigger.agentID === null
        ? 'every agent in its thread'
        : (agentNames.get(trigger.agentID) ?? trigger.agentID);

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
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Triggers</h1>

      <p className={pageStyles.muted}>
        A trigger wakes agents in an existing thread. The next wake and timing details use this
        device’s time zone ({new Intl.DateTimeFormat().resolvedOptions().timeZone}).
      </p>
      {triggers.length > 1 || search !== '' ? (
        <div
          className={css({
            backgroundColor: 'canvas',
            position: 'sticky',
            top: '0',
            zIndex: '1',
            paddingBlock: '2',
          })}
        >
          <SearchField
            label="Find a trigger"
            placeholder="Search notes, names or conditions"
            words={search}
            onSearch={setSearch}
          />
        </div>
      ) : null}
      {listed.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the triggers…
        </p>
      ) : null}
      {listed.isError ? (
        <p role="alert">
          The triggers did not load. {describeRequestError(listed.error)}{' '}
          <Pressable
            kind="plain"
            size="small"
            label="Load them again"
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          />
        </p>
      ) : null}
      {listed.isSuccess && triggers.length === 0 ? (
        <div>
          <p>No trigger is set.</p>
          <p className={pageStyles.muted}>
            Ask nixie in a conversation to set a trigger for that thread.
          </p>
        </div>
      ) : null}
      {listed.isSuccess && triggers.length > 0 && matches.size === 0 ? (
        <p role="status">No triggers match your search.</p>
      ) : null}
      <ul aria-label="Triggers" className={pageStyles.list}>
        {rows.map((row) => (
          <TriggerRow
            matches={matches.has(row)}
            name={row.name}
            wakes={row.wakes}
            key={row.trigger.triggerID}
            trigger={row.trigger}
          />
        ))}
      </ul>
    </main>
  );
}
