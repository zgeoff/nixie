import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { DisconnectControl } from './disconnect-control.tsx';
import { KeyForm } from './key-form.tsx';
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
              : `nixie can’t listen to recordings yet. Save a key for ${recordings.listener}, and you can attach one in the conversation.`}
          </p>
          <p className={pageStyles.muted}>
            When the assistant asks about a recording, nixie sends the recording to{' '}
            {recordings.listener}, at {new URL(recordings.origin).host}.
          </p>
          <ListHeading title="Listening key" detail={recordings.listener} />
          <KeyForm recordings={recordings} />
          <DisconnectControl recordings={recordings} />
          <ListenerForm
            key={`${recordings.model} ${recordings.dollarsPerSecond} ${recordings.dollarsPerQuestion}`}
            recordings={recordings}
          />
        </>
      )}
    </main>
  );
}
