import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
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

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Triggers</h1>

      {listed.isPending ? <p className={pageStyles.muted}>Loading the triggers…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The triggers did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && triggers.length === 0 ? (
        <p className={pageStyles.muted}>No trigger is set.</p>
      ) : null}
      <ul aria-label="Triggers" className={pageStyles.list}>
        {triggers.map((trigger) => (
          <TriggerRow agentNames={agentNames} key={trigger.triggerID} trigger={trigger} />
        ))}
      </ul>
    </main>
  );
}
