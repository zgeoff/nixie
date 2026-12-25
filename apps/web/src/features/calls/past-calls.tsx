import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatCallSummary } from './format-call-summary.ts';

const firstPage: string | null = null;

// The calls that are over, newest first.
export function PastCalls(): ReactNode {
  const nixie = useNixieClient();

  const past = useInfiniteQuery({
    queryKey: [...buildOperationKey('calls.list'), 'pages'],
    queryFn: (context) => {
      const input = context.pageParam === null ? {} : { before: context.pageParam };

      return runRead(nixie, 'calls.list', input);
    },
    initialPageParam: firstPage,
    getNextPageParam: (last) => (last.hasMore ? last.calls.at(-1)?.callID : undefined),
  });

  const calls = past.data?.pages
    .flatMap((page) => page.calls)
    .filter((call) => call.endedAtMs !== null);

  return (
    <section aria-label="Past calls" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Past calls</h2>
      {past.isError ? (
        <p role="alert">The past calls did not load. {describeCallError(past.error)}</p>
      ) : null}
      {calls?.length === 0 ? <p className={pageStyles.muted}>No calls yet.</p> : null}
      <ul className={pageStyles.list}>
        {calls?.map((call) => (
          <li className={pageStyles.row} key={call.callID}>
            <Link className={pageStyles.link} params={{ callID: call.callID }} to="/calls/$callID">
              <ShownTime atMs={call.openedAtMs} />
            </Link>
            <span className={pageStyles.muted}>{formatCallSummary(call)}</span>
          </li>
        ))}
      </ul>
      {past.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={past.isFetchingNextPage}
          onClick={() => {
            void past.fetchNextPage();
          }}
          type="button"
        >
          Show older calls
        </button>
      ) : null}
    </section>
  );
}
