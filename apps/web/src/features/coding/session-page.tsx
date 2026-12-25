import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CodingLoadFailure } from './coding-load-failure.tsx';
import { CODING_SUBJECT_TYPE } from './constants.ts';
import { formatSessionState } from './format-session-state.ts';
import { readCodingRefusal } from './read-coding-refusal.ts';
import { SessionControls } from './session-controls.tsx';
import { SessionHistory } from './session-history.tsx';
import { SessionMessageBox } from './session-message-box.tsx';
import type { OpenSession } from './types.ts';

export interface SessionPageProps {
  readonly codingID: string;
}

// One coding session: how it stands, its brief, what it waits for and its history, with everything
// you may do to it.
export function SessionPage(props: SessionPageProps): ReactNode {
  const nixie = useNixieClient();
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);

  const session = useQuery({
    ...buildOperationQuery(nixie, 'coding.open', { codingID: props.codingID }),
    enabled: forgotten === null,
  });

  // The query keeps the last answer it had, so a session forgotten elsewhere would stay on the page.
  const isGone = readCodingRefusal(session.error) === 'unknown-session';

  if (forgotten !== null) {
    return (
      <main className={pageStyles.page}>
        <p role="status">
          The session is forgotten.
          {forgotten.mayLeaveQuotes ? ` ${DAMAGED_MAY_LEAVE_QUOTES_TEXT}` : null}
        </p>
        <Link className={pageStyles.link} to="/coding">
          Coding
        </Link>
      </main>
    );
  }

  return (
    <main className={pageStyles.page}>
      <Link className={pageStyles.link} to="/coding">
        Coding
      </Link>
      {session.isPending ? <p className={pageStyles.muted}>Loading the session…</p> : null}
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
      {session.data === undefined || isGone ? null : (
        <SessionView
          onForgotten={(mayLeaveQuotes) => {
            setForgotten({ mayLeaveQuotes });
          }}
          session={session.data}
        />
      )}
    </main>
  );
}

interface SessionViewProps {
  readonly session: OpenSession;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

const words = css({ whiteSpace: 'pre-wrap' });

function SessionView(props: SessionViewProps): ReactNode {
  const session = props.session;

  return (
    <>
      <h1 className={pageStyles.heading}>{formatOutsideText(session.name)}</h1>
      <SessionFacts session={session} />
      <SessionControls session={session} />
      {session.brief === null || session.brief === '' ? null : (
        <p className={words}>{session.brief}</p>
      )}
      {session.question === null ? null : (
        <section aria-label="What it waits for">
          <h2 className={pageStyles.subheading}>What it waits for</h2>
          <p className={words}>{formatOutsideText(session.question)}</p>
        </section>
      )}
      <ForgetControl onForgotten={props.onForgotten} session={session} />
      <SessionHistory codingID={session.codingID} />
      {session.isFollowed ? (
        <SessionMessageBox codingID={session.codingID} />
      ) : (
        <p className={pageStyles.muted}>
          nixie doesn’t follow this session, so it takes no message.
        </p>
      )}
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
      <p className={pageStyles.muted}>
        {state === null ? null : `${state} · `}
        {session.how === 'started'
          ? 'runs outside nixie, which started it'
          : 'runs outside nixie, which did not start it'}
        {session.target === null ? null : ` · on ${session.target}`}
        {session.lastEventAtMs === null ? null : (
          <>
            {' '}
            · last event <ShownTime atMs={session.lastEventAtMs} />
          </>
        )}
      </p>
      {session.repo === null ? null : (
        <p className={pageStyles.muted}>
          {session.repo.url} at {session.repo.ref}
        </p>
      )}
      {session.isPaused ? <p>Paused. The session keeps running.</p> : null}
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

function ForgetControl(props: SessionViewProps): ReactNode {
  const session = props.session;
  const [isOpen, setOpen] = useState(false);

  // nixie refuses to forget a session that it still follows or starts
  if (session.isFollowed || session.state === 'starting') {
    return null;
  }

  return isOpen ? (
    <ForgetConfirmation
      label="Forget this session"
      onClosed={() => {
        setOpen(false);
      }}
      onForgotten={props.onForgotten}
      question="Forget this session for good?"
      shownBy="coding.open"
      subject={{ type: CODING_SUBJECT_TYPE, id: session.codingID }}
    />
  ) : (
    <button
      className={pageStyles.button}
      onClick={() => {
        setOpen(true);
      }}
      type="button"
    >
      Forget
    </button>
  );
}
