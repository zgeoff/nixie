import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildSessionQuery } from './build-session-query.ts';
import { CodingLoadFailure } from './coding-load-failure.tsx';
import { CODING_SUBJECT_TYPE } from './constants.ts';
import { formatSessionStanding } from './format-session-standing.ts';
import { formatSessionState } from './format-session-state.ts';
import { SessionControls } from './session-controls.tsx';
import { SessionHistory } from './session-history.tsx';
import { SessionMessageBox } from './session-message-box.tsx';
import type { OpenSession, SessionVisit } from './types.ts';

export interface SessionPageProps {
  readonly codingID: string;
}

// One coding session: how it stands, its brief, what it waits for and its history, with everything
// you may do to it.
export function SessionPage(props: SessionPageProps): ReactNode {
  const [forgotten, setForgotten] = useState<true | null>(null);

  if (forgotten === null) {
    return (
      <ReadSession
        codingID={props.codingID}
        onForgotten={() => {
          setForgotten(true);
        }}
      />
    );
  }

  return (
    <main className={pageStyles.page}>
      <p role="status">The session is forgotten.</p>
      <BackLink to="/coding" label="Coding" />
    </main>
  );
}

interface ReadSessionProps {
  readonly codingID: string;
  readonly onForgotten: () => void;
}

// The session as nixie holds it. It leaves the page with its reads once you forget the session here.
function ReadSession(props: ReadSessionProps): ReactNode {
  const nixie = useNixieClient();
  const [visitID] = useState(() => crypto.randomUUID());
  const visit = { codingID: props.codingID, visitID };
  const session = useQuery(buildSessionQuery(nixie, visit));
  const isGone = session.data === null;

  return (
    <main className={cx(pageStyles.page, css({ lg: { maxWidth: '75rem' } }))}>
      <BackLink to="/coding" label="Coding" />
      {session.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the session…
        </p>
      ) : null}
      {isGone ? <p role="alert">No session has this ID. It may be forgotten.</p> : null}
      {session.isError && !isGone ? (
        <CodingLoadFailure
          error={session.error}
          onRetry={() => {
            void session.refetch();
          }}
          sentence="The session did not load."
        />
      ) : null}
      {session.data === undefined || session.data === null ? null : (
        <SessionView onForgotten={props.onForgotten} session={session.data} visit={visit} />
      )}
    </main>
  );
}

interface SessionViewProps {
  readonly session: OpenSession;
  readonly visit: SessionVisit;
  readonly onForgotten: () => void;
}

const words = css({ whiteSpace: 'pre-wrap' });

function SessionView(props: SessionViewProps): ReactNode {
  const session = props.session;

  return (
    <>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>
          {formatOutsideText(session.name) || 'Unnamed session'}
        </h1>
        <div className={pageStyles.actions}>
          <SessionControls session={session} />
          <ForgetControl onForgotten={props.onForgotten} session={session} />
        </div>
      </div>
      <SessionFacts session={session} />
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: { base: 'minmax(0,1fr)', lg: 'minmax(0,1.5fr) minmax(20rem,1fr)' },
          gap: '6',
          alignItems: 'start',
          '& > section': { lg: { gridColumn: '1', gridRow: '1' } },
        })}
      >
        <aside
          aria-label="Session details"
          className={css({
            display: 'grid',
            gridTemplateColumns: 'minmax(0,1fr)',
            gap: '5',
            minWidth: '0',
            borderWidth: '1px',
            borderColor: 'border.hairline',
            borderRadius: 'panel',
            padding: '4',
            backgroundColor: 'bg.card',
            lg: {
              gridColumn: '2',
              position: 'sticky',
              top: '3',
              maxHeight: 'calc(100dvh - {sizes.appBar} - 3rem)',
              overflowY: 'auto',
            },
          })}
        >
          {!session.isFollowed || session.question === null ? null : (
            <section
              aria-label="Question"
              className={css({
                borderInlineStartWidth: '5px',
                borderColor: 'bright.yellow',
                paddingInlineStart: '3',
                display: 'grid',
                gap: '1',
              })}
            >
              <h2 className={pageStyles.subheading}>Question</h2>
              <p className={words}>{formatOutsideText(session.question)}</p>
            </section>
          )}
          {session.isFollowed ? (
            <SessionMessageBox codingID={session.codingID} />
          ) : (
            <p className={pageStyles.muted}>nixie isn’t following this session.</p>
          )}
          {session.brief === null || session.brief === '' ? null : (
            <section aria-label="Brief" className={css({ display: 'grid', gap: '2' })}>
              <h2 className={pageStyles.subheading}>Brief</h2>
              <p className={words}>{formatOutsideText(session.brief)}</p>
            </section>
          )}
        </aside>
        <SessionHistory visit={props.visit} />
      </div>
    </>
  );
}

interface ForgetControlProps {
  readonly session: OpenSession;
  readonly onForgotten: () => void;
}

function ForgetControl(props: ForgetControlProps): ReactNode {
  const session = props.session;
  const [isOpen, setOpen] = useState(false);

  // nixie refuses to forget a session that it still follows or starts
  if (session.isFollowed || session.state === 'starting') {
    return null;
  }

  return (
    <>
      <ActionMenu
        label="Session actions"
        items={[
          {
            label: 'Forget',
            onSelect: () => {
              setOpen(true);
            },
          },
        ]}
      />
      {isOpen ? (
        <ForgetConfirmation
          label="Forget this session"
          onClosed={() => {
            setOpen(false);
          }}
          onForgotten={props.onForgotten}
          question={`Forget “${formatOutsideText(session.name) || 'Unnamed session'}” and its saved history?`}
          shownBy="coding.open"
          subject={{ type: CODING_SUBJECT_TYPE, id: session.codingID }}
        />
      ) : null}
    </>
  );
}

interface SessionFactsProps {
  readonly session: OpenSession;
}

function SessionFacts(props: SessionFactsProps): ReactNode {
  const session = props.session;
  const state = formatSessionState(session);

  return (
    <>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '3',
          textStyle: 'note',
          color: 'text.muted',
        })}
      >
        {state === null ? null : (
          <strong
            className={css({
              textStyle: 'noteStrong',
              backgroundColor: 'bg.slip',
              color: 'text',
              borderRadius: 'round',
              paddingInline: '3',
              paddingBlock: '1',
              '&[data-waiting]': { backgroundColor: 'bright.yellow', color: 'text.onBright' },
            })}
            data-waiting={session.state === 'waiting' || undefined}
          >
            {state}
          </strong>
        )}
        <span>{formatSessionStanding(session)}</span>
        {session.lastEventAtMs === null ? (
          <span>No events yet</span>
        ) : (
          <span>
            Last event <ShownTime atMs={session.lastEventAtMs} />
          </span>
        )}
      </div>
      <dl
        className={css({
          display: 'grid',
          gridTemplateColumns: 'auto minmax(0,1fr)',
          columnGap: '4',
          rowGap: '1',
          textStyle: 'note',
          '& dt': { color: 'text.muted' },
          '& dd': { overflowWrap: 'anywhere' },
        })}
      >
        {session.target === null ? null : (
          <>
            <dt>Machine</dt>
            <dd>{session.target}</dd>
          </>
        )}
        {session.repo === null ? null : (
          <>
            <dt>Repository</dt>
            <dd>{session.repo.url}</dd>
            <dt>Ref</dt>
            <dd>
              <code>{session.repo.ref}</code>
            </dd>
          </>
        )}
      </dl>
      {session.isPaused && session.isFollowed ? <p>Paused. The session keeps running.</p> : null}
      {session.isStopWanted && session.state !== 'ended' ? (
        <p>Stopping. nixie tries until the coding service answers.</p>
      ) : null}
      {session.state === 'lost' ? (
        <p>
          nixie doesn’t know whether this session began. Look for it in the coding service, because
          nixie can’t stop it.
        </p>
      ) : null}
    </>
  );
}
