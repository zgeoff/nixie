import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ConnectionHeading } from '../../system/design/connection-heading/connection-heading.tsx';
import { Icon } from '../../system/design/icon/icon.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
      <ConnectionHeading
        title="Recordings"
        needsSetup={recordings === undefined ? undefined : !recordings.isConnected}
      >
        <Icon name="mic" size="26" />
      </ConnectionHeading>
      {read.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading how nixie listens…
        </p>
      ) : null}
      {read.isError ? (
        <p role="alert">
          This page did not load. {describeRequestError(read.error)}{' '}
          <Pressable
            label="Load it again"
            kind="plain"
            size="medium"
            onClick={() => {
              void read.refetch();
            }}
          />
        </p>
      ) : null}
      {recordings === undefined ? null : (
        <>
          <div className={css({ display: 'grid', gap: '2', maxWidth: '68ch' })}>
            <h2 className={pageStyles.subheading}>{recordings.listener}</h2>
            <p className={css({ textStyle: 'lead' })}>
              {recordings.isConnected
                ? 'The assistant can answer questions about recordings you attach.'
                : `nixie can’t listen to recordings yet. ${recordings.unavailable?.message ?? 'Choose an account and allow recordings before asking about one.'}`}
            </p>
            <p className={pageStyles.muted}>
              You can attach recordings and use voice typing without an account.
            </p>
            <p className={css({ textStyle: 'reason' })}>
              When the assistant asks about a recording, nixie sends the recording to{' '}
              {recordings.listener}, at {new URL(recordings.origin).host}.
            </p>
          </div>
          <AccountControls purposes={['recordings']} />
          <ListenerForm recordings={recordings} />
        </>
      )}
    </main>
  );
}
