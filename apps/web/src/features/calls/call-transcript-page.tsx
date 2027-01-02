import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CallWords } from './call-words.tsx';
import { formatRingOver } from './format-ring-over.ts';
import { isCallShown } from './is-call-shown.ts';
import { useCallSession } from './session/use-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';
import { useThreadLink } from './use-thread-link.ts';

// What was said on one call, which the report of the call links to.
export function CallTranscriptPage(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const nixie = useNixieClient();
  const linkThread = useThreadLink();
  const snapshot = useCallSnapshot(useCallSession());
  const inBar = snapshot.callID === params['callID'] && isCallShown(snapshot.phase);

  const read = useQuery(
    buildOperationQuery(nixie, 'calls.read', { callID: params['callID'] ?? '' }),
  );

  const asked = read.data?.asked;
  const owners = useItemOwners();
  const agentName = owners.options.find((agent) => agent.agentID === asked?.agentID)?.label;
  const reason = asked?.summaryReason ?? '';

  return (
    <main className={cx(pageStyles.page, css({ height: 'full', minHeight: '16rem' }))}>
      <header
        className={css({
          flexShrink: '0',
          paddingBottom: '2',
          borderBottomWidth: '1px',
          borderColor: 'border.hairline',
        })}
      >
        <div className={pageStyles.rowHeader}>
          {inBar || asked === undefined || asked === null || linkThread === undefined ? null : (
            <BackLink label="Back to the thread" to={linkThread(asked.parentThreadID)} />
          )}
          <h1 className={pageStyles.heading}>Call transcript</h1>
        </div>
        {inBar || asked === undefined || asked === null ? null : (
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
      {reason === '' ? null : <p className={pageStyles.muted}>{reason}</p>}
      {asked === null ? <p>nixie has no record of that call.</p> : null}
      {asked === undefined || asked === null ? null : (
        <Transcript
          key={asked.threadID}
          agentName={agentName}
          hasEnded={asked.state === 'ended'}
          threadID={asked.threadID}
        />
      )}
    </main>
  );
}

interface TranscriptProps {
  readonly agentName: string | undefined;
  readonly hasEnded: boolean;
  readonly threadID: string;
}

function Transcript(props: TranscriptProps): ReactNode {
  // Hanging up must not take a reader back to the first page.
  const [newestFirst] = useState(!props.hasEnded);

  return (
    <div
      data-follow={newestFirst || undefined}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        flex: '1',
        minHeight: '0',
        overflowY: 'auto',
        scrollbarWidth: 'thin',
        paddingInline: '1',
        '&[data-follow]': { flexDirection: 'column-reverse' },
        '& > section': { flexShrink: '0', width: 'full' },
      })}
    >
      <CallWords {...props} isNewestFirst={newestFirst} />
    </div>
  );
}
