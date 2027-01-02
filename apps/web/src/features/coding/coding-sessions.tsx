import {
  Badge,
  Empty,
  List,
  Loading,
  Row,
  SearchForm,
  SearchToolbar,
  Section,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatSessionStanding } from './format-session-standing.ts';
import { pickSessionBadge } from './pick-session-badge.ts';

export function CodingSessions(): ReactNode {
  const [words, setWords] = useState('');
  const filter = words.trim().toLocaleLowerCase();

  return (
    <>
      <SearchToolbar
        isSticky
        search={
          <SearchForm
            formLabel="Search coding sessions"
            label="Find a session"
            onSearch={setWords}
            onSubmit={() => {
              setWords(words.trim());
            }}
            placeholder="Search by name or status"
            words={words}
          />
        }
      />
      <SessionList filter={filter} ended={false} heading="Open sessions" />
      <SessionList filter={filter} ended heading="Past sessions" />
    </>
  );
}

interface SessionListProps {
  readonly filter: string;
  readonly ended: boolean;
  readonly heading: string;
}

function SessionList(props: SessionListProps): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'coding.list', { ended: props.ended }));
  const sessions = listed.data?.sessions ?? [];
  const empty = props.ended ? 'No past sessions yet.' : 'No open sessions.';

  const rows = sessions
    .map((session) => {
      const shown = { ...session, isFollowed: !props.ended };

      return {
        ...session,
        name: formatOutsideText(session.name) || 'Unnamed session',
        badge: pickSessionBadge(shown),
        standing: formatSessionStanding(shown),
      };
    })
    .filter((session) =>
      [session.name, session.standing, session.badge?.text ?? ''].some((word) =>
        word.toLocaleLowerCase().includes(props.filter),
      ),
    )
    .toSorted(
      (left, right) => Number(right.badge?.tone === 'pink') - Number(left.badge?.tone === 'pink'),
    );

  return (
    <Section detail={listed.isSuccess ? rows.length : undefined} title={props.heading}>
      {listed.isPending ? <Loading>Loading sessions…</Loading> : null}
      <ReadProblem read={listed}>The sessions did not load.</ReadProblem>
      {listed.data !== undefined && rows.length === 0 ? (
        <Empty isSearch={props.filter !== ''}>
          {sessions.length > 0 ? 'No matching sessions.' : empty}
        </Empty>
      ) : null}
      {rows.length === 0 ? null : (
        <List aria-label={props.heading}>
          {rows.map((session) => (
            <Row
              facts={
                <>
                  {session.standing}
                  {session.lastEventAtMs === null ? null : (
                    <>
                      {' '}
                      · Last event <ShownTime atMs={session.lastEventAtMs} />
                    </>
                  )}
                </>
              }
              key={session.codingID}
              linkArea="row"
              mark={
                session.badge === null ? null : (
                  <Badge tone={session.badge.tone}>{session.badge.text}</Badge>
                )
              }
              title={
                <Link params={{ codingID: session.codingID }} to="/coding/$codingID">
                  {session.name}
                </Link>
              }
              titleLevel={3}
            />
          ))}
        </List>
      )}
    </Section>
  );
}
