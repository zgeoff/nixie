import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ConnectionHeading } from '../../system/design/connection-heading/connection-heading.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ConnectedNumber } from './connected-number.tsx';

// The assistant's own phone number: the form that connects one, or the one that is connected.
export function TextsPage(): ReactNode {
  const nixie = useNixieClient();
  const connected = useQuery(buildOperationQuery(nixie, 'texts.read-number', {}));

  return (
    <main className={pageStyles.page}>
      <ConnectionHeading
        title="Texts"
        needsSetup={connected.data === undefined ? undefined : connected.data === null}
      >
        <svg
          width="26"
          height="26"
          viewBox="0 0 26 26"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          <path d="M7 4h12a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4h-8l-6 4v-5a4 4 0 0 1-2-3V8a4 4 0 0 1 4-4Z" />
          <path d="M8 10h10m-10 4h6" />
        </svg>
      </ConnectionHeading>
      <p className={css({ textStyle: 'reason', maxWidth: '65ch' })}>
        The assistant sends and reads texts through Twilio with a number of its own. Before texting
        someone you don’t know, the assistant asks you first.
      </p>
      {connected.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the number…
        </p>
      ) : null}
      {connected.isError ? (
        <p role="alert">
          The number did not load. {describeRequestError(connected.error)}{' '}
          <Pressable
            label="Load it again"
            kind="plain"
            size="medium"
            onClick={() => {
              void connected.refetch();
            }}
          />
        </p>
      ) : null}
      {connected.data === undefined ? null : (
        <ConnectedNumber number={connected.data?.number ?? null} />
      )}
    </main>
  );
}
