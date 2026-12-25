import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { ActionRow } from '../../system/activity/action-row.tsx';
import { collectLatestRecords } from '../../system/activity/collect-latest-records.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CallWords } from './call-words.tsx';
import { formatCallSummary } from './format-call-summary.ts';
import type { ListedCall } from './types.ts';

export interface PastCallPageProps {
  readonly callID: string;
}

// One call: how it ended, every line and what it did.
export function PastCallPage(props: PastCallPageProps): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'calls.list', { callID: props.callID }));
  const call = listed.data?.calls[0];

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Call</h1>
      <Link className={pageStyles.link} to="/calls">
        All calls
      </Link>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the call…</p> : null}
      {listed.isError ? (
        <p role="alert">The call did not load. {describeCallError(listed.error)}</p>
      ) : null}
      {listed.isSuccess && call === undefined ? <p>nixie has no record of this call.</p> : null}
      {call === undefined ? null : <PastCall call={call} />}
    </main>
  );
}

interface PastCallProps {
  readonly call: ListedCall;
}

function PastCall(props: PastCallProps): ReactNode {
  const call = props.call;

  return (
    <>
      <p>
        <ShownTime atMs={call.openedAtMs} />
        {' · '}
        {call.endedAtMs === null ? 'It is still going on.' : formatCallSummary(call)}
      </p>
      {call.reason === null ? null : <p>nixie rang because: {call.reason}</p>}
      <h2 className={pageStyles.subheading}>What was said</h2>
      <CallWords isNewestFirst={false} threadID={call.threadID} />
      <h2 className={pageStyles.subheading}>What it did</h2>
      <CallActions threadID={call.threadID} />
    </>
  );
}

const firstPage: number | null = null;
const PAGE_ACTIONS = 100;

interface CallActionsProps {
  readonly threadID: string;
}

function CallActions(props: CallActionsProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const about = { type: 'threads.thread', id: props.threadID };

  const activity = useInfiniteQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'call', props.threadID],
    queryFn: (context) =>
      runRead(nixie, 'kernel.activity', {
        about,
        newestFirst: true,
        limit: PAGE_ACTIONS,
        ...(context.pageParam === null ? {} : { beforeSeq: context.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (last) => (last.hasMore ? (last.nextBeforeSeq ?? undefined) : undefined),
  });

  const records = collectLatestRecords(activity.data?.pages.flatMap((page) => page.records) ?? []);

  return (
    <>
      {activity.isError ? (
        <p role="alert">The actions did not load. {describeCallError(activity.error)}</p>
      ) : null}
      {activity.isSuccess && records.length === 0 ? (
        <p className={pageStyles.muted}>It used no tools.</p>
      ) : null}
      <ol aria-label="Actions of the call" className={pageStyles.list}>
        {records.map((record) => (
          <ActionRow actors={actors} key={record.id} record={record} />
        ))}
      </ol>
      {activity.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={activity.isFetchingNextPage}
          onClick={() => {
            void activity.fetchNextPage();
          }}
          type="button"
        >
          Show more
        </button>
      ) : null}
    </>
  );
}
