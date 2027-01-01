import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CodingLoadFailure } from './coding-load-failure.tsx';
import { formatSessionStanding } from './format-session-standing.ts';
import { formatSessionState } from './format-session-state.ts';

export function CodingSessions(): ReactNode {
  return (
    <>
      <SessionList ended={false} heading="Open sessions" />
      <SessionList ended heading="Past sessions" />
    </>
  );
}

interface SessionListProps {
  readonly ended: boolean;
  readonly heading: string;
}

function SessionList(props: SessionListProps): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'coding.list', { ended: props.ended }));
  const sessions = listed.data?.sessions ?? [];

  const rows = sessions.toSorted(
    (left, right) => Number(right.state === 'waiting') - Number(left.state === 'waiting'),
  );

  return (
    <section aria-label={props.heading} className={pageStyles.stack}>
      <ListHeading title={props.heading} detail={listed.isSuccess ? rows.length : undefined} />
      {listed.isPending ? <p role="status">Loading sessions…</p> : null}
      {listed.isError ? (
        <CodingLoadFailure
          error={listed.error}
          onRetry={() => {
            void listed.refetch();
          }}
          sentence="The sessions did not load."
        />
      ) : null}
      {listed.isSuccess && rows.length === 0 ? (
        <p className={pageStyles.muted}>No sessions.</p>
      ) : null}
      {rows.length === 0 ? null : (
        <ul className={pageStyles.list}>
          {rows.map((session) => {
            const shown = { ...session, isFollowed: !props.ended };
            const state = formatSessionState(shown);

            return (
              <li className={pageStyles.row} key={session.codingID}>
                <Link
                  className={css({
                    textStyle: 'panelTitle',
                    color: 'text',
                    overflowWrap: 'anywhere',
                    _hover: { textDecoration: 'underline', textUnderlineOffset: '4px' },
                  })}
                  params={{ codingID: session.codingID }}
                  to="/coding/$codingID"
                >
                  {formatOutsideText(session.name) || 'Unnamed session'}
                </Link>
                <span className={pageStyles.muted}>
                  {state === null ? null : `${state} · `}
                  {formatSessionStanding(shown)}
                  {session.lastEventAtMs === null ? null : (
                    <>
                      {' '}
                      · Last event <ShownTime atMs={session.lastEventAtMs} />
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
