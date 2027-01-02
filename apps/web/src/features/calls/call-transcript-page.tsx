import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CallWords } from './call-words.tsx';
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
  const reason = asked?.summaryReason ?? '';

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Call transcript</h1>
        {asked === undefined || asked === null || linkThread === undefined ? null : (
          <Link className={pageStyles.sectionLink} to={linkThread(asked.parentThreadID)}>
            Back to the thread
          </Link>
        )}
      </div>
      {read.isPending ? <p className={pageStyles.muted}>Loading the call…</p> : null}
      {read.isError ? (
        <p role="alert">The call did not load. {describeRequestError(read.error)}</p>
      ) : null}
      {reason === '' ? null : <p className={pageStyles.muted}>{reason}</p>}
      {asked === null ? <p>nixie has no record of that call.</p> : null}
      {asked === undefined || asked === null ? null : (
        <CallWords isNewestFirst={false} threadID={asked.threadID} />
      )}
    </main>
  );
}
