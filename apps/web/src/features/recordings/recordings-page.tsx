import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AccountControls } from '../../system/modules/account-controls.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ListenerForm } from './listener-form.tsx';

// Whether nixie can listen to a recording, who listens, and what a question costs.
export function RecordingsPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'recordings.read', {}));
  const recordings = read.data;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Recordings</h1>
      {read.isPending ? <p className={pageStyles.muted}>Loading how nixie listens…</p> : null}
      {read.isError ? (
        <p role="alert">
          This page did not load. {describeRequestError(read.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {recordings === undefined ? null : (
        <>
          <p>
            {recordings.isConnected
              ? `nixie can listen to a recording that you attach in the conversation. ${recordings.listener} does the listening.`
              : `nixie can’t listen to recordings yet. ${recordings.unavailable?.message ?? 'Choose an account and allow recordings before asking about one.'}`}
          </p>
          <p className={pageStyles.muted}>
            When the assistant asks about a recording, nixie sends the recording to{' '}
            {recordings.listener}, at {new URL(recordings.origin).host}.
          </p>
          <AccountControls purposes={['recordings']} />
          <ListenerForm
            key={`${recordings.connectionID} ${recordings.model} ${recordings.dollarsPerSecond} ${recordings.dollarsPerQuestion}`}
            recordings={recordings}
          />
        </>
      )}
    </main>
  );
}
