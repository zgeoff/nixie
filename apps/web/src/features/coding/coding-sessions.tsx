import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { SearchForm } from '../../system/design/search-field/search-form.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CodingLoadFailure } from './coding-load-failure.tsx';
import { formatSessionStanding } from './format-session-standing.ts';
import { formatSessionState } from './format-session-state.ts';

export function CodingSessions(): ReactNode {
  const [words, setWords] = useState('');
  const filter = words.trim().toLocaleLowerCase();

  return (
    <>
      <SearchForm
        formLabel="Search coding sessions"
        onSubmit={() => {
          setWords(words.trim());
        }}
        words={words}
        label="Find a session"
        placeholder="Search by name or status"
        onSearch={setWords}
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
    .map((session) => ({ ...session, name: formatOutsideText(session.name) || 'Unnamed session' }))
    .filter((session) => {
      const shown = { ...session, isFollowed: !props.ended };

      return [session.name, formatSessionStanding(shown), formatSessionState(shown) ?? ''].some(
        (word) => word.toLocaleLowerCase().includes(props.filter),
      );
    })
    .toSorted(
      (left, right) =>
        Number(right.how === 'started' && right.state === 'waiting') -
        Number(left.how === 'started' && left.state === 'waiting'),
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
        <p className={pageStyles.muted}>{sessions.length > 0 ? 'No matching sessions.' : empty}</p>
      ) : null}
      {rows.length === 0 ? null : (
        <ul className={pageStyles.list}>
          {rows.map((session) => {
            const shown = { ...session, isFollowed: !props.ended };
            const state = formatSessionState(shown);
            const description = `standing-${session.codingID}`;

            return (
              <li
                key={session.codingID}
                className={css({ borderBottomWidth: '1px', borderColor: 'border.hairline' })}
              >
                <Link
                  className={css({
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0,1fr)',
                    gap: '1',
                    paddingBlock: '4',
                    borderRadius: 'block',
                    paddingInline: '2',
                    _focusVisible: { outline: '3px solid {colors.border.focus}' },
                    color: 'text',
                    overflowWrap: 'anywhere',
                    _hoverable: { _hover: { backgroundColor: 'bg.slip' } },
                  })}
                  aria-label={session.name}
                  aria-describedby={
                    state === null ? description : `state-${session.codingID} ${description}`
                  }
                  params={{ codingID: session.codingID }}
                  to="/coding/$codingID"
                >
                  <span className={pageStyles.rowHeader}>
                    <span className={css({ textStyle: 'panelTitle' })}>{session.name}</span>
                    {state === null ? null : (
                      <span
                        className={css({
                          textStyle: 'noteStrong',
                          borderRadius: 'round',
                          paddingInline: '2.5',
                          paddingBlock: '1',
                          backgroundColor: 'bg.raised',
                          '&[data-waiting]': {
                            backgroundColor: 'bright.yellow',
                            color: 'text.onBright',
                          },
                        })}
                        id={`state-${session.codingID}`}
                        data-waiting={session.state === 'waiting' || undefined}
                      >
                        {state}
                      </span>
                    )}
                  </span>
                  <span id={description} className={pageStyles.muted}>
                    {formatSessionStanding(shown)}
                    {session.lastEventAtMs === null ? null : (
                      <>
                        {' '}
                        · Last event <ShownTime atMs={session.lastEventAtMs} />
                      </>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
