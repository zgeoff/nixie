import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CallWords } from './call-words.tsx';
import { formatRingOver } from './format-ring-over.ts';
import { useThreadLink } from './use-thread-link.ts';

// What was said on one call, which the report of the call links to.
export function CallTranscriptPage(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const nixie = useNixieClient();
  const linkThread = useThreadLink();

  const read = useQuery(
    buildOperationQuery(nixie, 'calls.read', { callID: params['callID'] ?? '' }),
  );

  const asked = read.data?.asked;
  const owners = useItemOwners();
  const agentName = owners.options.find((agent) => agent.agentID === asked?.agentID)?.label;

  return (
    <main className={pageStyles.page}>
      <header
        className={css({
          position: 'sticky',
          top: '0',
          backgroundColor: 'bg.page',
          zIndex: '1',
          paddingBottom: '2',
          borderBottomWidth: '1px',
          borderColor: 'border.hairline',
        })}
      >
        <div className={pageStyles.rowHeader}>
          <h1 className={pageStyles.heading}>Call transcript</h1>
          {asked === undefined || asked === null || linkThread === undefined ? null : (
            <BackLink label="Back to the thread" to={linkThread(asked.parentThreadID)} />
          )}
        </div>
        {asked === undefined || asked === null ? null : (
          <div className={pageStyles.actions}>
            {agentName === undefined ? null : (
              <strong className={css({ textStyle: 'panelTitle', lineClamp: '2' })}>
                You and {agentName}
              </strong>
            )}
            {asked.state === 'ended' ? (
              <p className={pageStyles.muted}>{formatRingOver(asked)}</p>
            ) : null}
          </div>
        )}
      </header>
      {read.isPending ? <p className={pageStyles.muted}>Loading the call…</p> : null}
      {read.isError ? (
        <div className={pageStyles.actions}>
          <p role="alert">The call did not load. {describeRequestError(read.error)}</p>
          <Pressable
            kind="plain"
            size="small"
            label="Try again"
            disabled={read.isFetching}
            onClick={() => {
              void read.refetch();
            }}
          />
        </div>
      ) : null}
      {asked === null ? <p>nixie has no record of that call.</p> : null}
      {asked === undefined || asked === null ? null : (
        <CallWords
          agentName={agentName}
          isNewestFirst={false}
          hasEnded={asked.state === 'ended'}
          threadID={asked.threadID}
        />
      )}
    </main>
  );
}
