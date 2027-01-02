import {
  ActionMenu,
  Badge,
  FactList,
  Inline,
  Loading,
  Note,
  Notice,
  Page,
  PageHeader,
  Section,
  Stack,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildSessionQuery } from './build-session-query.ts';
import { CODING_SUBJECT_TYPE } from './constants.ts';
import { formatSessionStanding } from './format-session-standing.ts';
import { pickSessionBadge } from './pick-session-badge.ts';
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
  const [isForgotten, setForgotten] = useState(false);

  return isForgotten ? (
    <Page>
      <PageHeader back={<BackLink label="Coding" to="/coding" />} title="Session forgotten" />
      <p role="status">The session is forgotten.</p>
    </Page>
  ) : (
    <ReadSession
      codingID={props.codingID}
      onForgotten={() => {
        setForgotten(true);
      }}
    />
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
  const read = useQuery(buildSessionQuery(nixie, visit));
  const session = read.data ?? null;
  const isGone = read.data === null;

  return (
    <Page width="split">
      <PageHeader
        actions={
          session === null ? null : (
            <>
              <SessionControls session={session} />
              <ForgetControl onForgotten={props.onForgotten} session={session} />
            </>
          )
        }
        back={<BackLink label="Coding" to="/coding" />}
        facts={session === null ? null : <SessionFacts session={session} />}
        title={session === null ? pickEmptyTitle(isGone) : formatSessionName(session)}
      />
      {read.isPending ? <Loading>Loading the session…</Loading> : null}
      {isGone ? (
        <p role="alert">No session has this ID. It may be forgotten.</p>
      ) : (
        <ReadProblem read={read}>The session did not load.</ReadProblem>
      )}
      {session === null ? null : <SessionBody session={session} visit={visit} />}
    </Page>
  );
}

interface SessionProps {
  readonly session: OpenSession;
}

interface ForgetControlProps extends SessionProps {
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
          question={`Forget “${formatSessionName(session)}” and its saved history?`}
          shownBy="coding.open"
          subject={{ type: CODING_SUBJECT_TYPE, id: session.codingID }}
        />
      ) : null}
    </>
  );
}

function formatSessionName(session: OpenSession): string {
  return formatOutsideText(session.name) || 'Unnamed session';
}

function SessionFacts(props: SessionProps): ReactNode {
  const session = props.session;
  const badge = pickSessionBadge(session);

  return (
    <Inline gap="loose">
      {badge === null ? null : <Badge tone={badge.tone}>{badge.text}</Badge>}
      <span>{formatSessionStanding(session)}</span>
      {session.lastEventAtMs === null ? (
        <span>No events yet</span>
      ) : (
        <span>
          Last event <ShownTime atMs={session.lastEventAtMs} />
        </span>
      )}
    </Inline>
  );
}

function pickEmptyTitle(isGone: boolean): string {
  return isGone ? 'Session gone' : 'Coding session';
}

// The history beside the details, which stay in view while it scrolls. On a phone the details come
// first, because they hold the question and the answer to it.
const columns = css({
  display: 'grid',
  gap: '6',
  gridTemplateColumns: { base: 'minmax(0,1fr)', lg: 'minmax(0,1.5fr) minmax(20rem,1fr)' },
  lg: {
    '& > aside': {
      gridColumn: '2',
      maxHeight: 'calc(100dvh - {sizes.appBar} - 3rem)',
      overflowY: 'auto',
      padding: '1',
      position: 'sticky',
      top: '3',
    },
    '& > div': { gridColumn: '1', gridRow: '1' },
  },
  alignItems: 'start',
});

const words = css({ whiteSpace: 'pre-wrap' });

interface SessionBodyProps extends SessionProps {
  readonly visit: SessionVisit;
}

function SessionBody(props: SessionBodyProps): ReactNode {
  const session = props.session;

  const facts = [
    { label: 'Machine', value: session.target },
    { label: 'Repository', value: session.repo?.url ?? null },
    { label: 'Ref', value: session.repo === null ? null : <code>{session.repo.ref}</code> },
  ].filter((fact) => fact.value !== null);

  return (
    <>
      <SessionNotices session={session} />
      <div className={columns}>
        <aside aria-label="Session details">
          <Stack>
            {!session.isFollowed || session.question === null ? null : (
              <section aria-label="Question">
                <Notice title="Question" tone="pink">
                  <p className={words}>{formatOutsideText(session.question)}</p>
                </Notice>
              </section>
            )}
            {session.isFollowed ? <SessionMessageBox codingID={session.codingID} /> : null}
            {session.isFollowed || session.state === 'starting' ? null : (
              <Note>nixie isn’t following this session.</Note>
            )}
            {session.brief === null || session.brief === '' ? null : (
              <Section size="group" title="Brief">
                <p className={words}>{formatOutsideText(session.brief)}</p>
              </Section>
            )}
            {facts.length === 0 ? null : <FactList facts={facts} />}
          </Stack>
        </aside>
        <div>
          <SessionHistory visit={props.visit} />
        </div>
      </div>
    </>
  );
}

function SessionNotices(props: SessionProps): ReactNode {
  const session = props.session;

  return (
    <>
      {session.isPaused && session.isFollowed ? (
        <Notice tone="plain">Paused. The session keeps running.</Notice>
      ) : null}
      {session.isStopWanted && session.state !== 'ended' ? (
        <Notice tone="sky">Stopping. nixie tries until the coding service answers.</Notice>
      ) : null}
      {session.state === 'lost' ? (
        <Notice tone="yellow">
          nixie doesn’t know whether this session began. Look for it in the coding service, because
          nixie can’t stop it.
        </Notice>
      ) : null}
    </>
  );
}
