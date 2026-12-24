import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useLocation } from '@tanstack/react-router';
import type { ReactNode, RefCallback } from 'react';
import { Fragment, useCallback, useRef } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { useShownThread } from '../../system/live/use-shown-thread.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { ReplyText } from '../../system/text/reply-text.tsx';
import { useThreadNotes } from '../../system/timeline/use-thread-notes.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { collectTimeline } from './collect-timeline.ts';
import { pickPlaceMessage } from './pick-place-message.ts';
import type { TaskTurn, ThreadEntry } from './types.ts';

export interface TaskThreadProps {
  readonly taskID: string;
  readonly threadID: string;
}

const PAGE_MESSAGES = 50;
const MOST_MARKED = 200;
const FIRST_PAGE: string | null = null;
const timeline = css({ display: 'flex', flexDirection: 'column', gap: '3' });

// What a task read and said, with what each of its turns did, oldest first.
export function TaskThread(props: TaskThreadProps): ReactNode {
  const threadID = props.threadID;
  const nixie = useNixieClient();

  useShownThread(threadID);

  const pages = useInfiniteQuery({
    queryKey: [...buildOperationKey('threads.read'), 'pages', threadID],
    queryFn: (context) =>
      runRead(nixie, 'threads.read', {
        threadID,
        include: ['user', 'assistant', 'others'],
        newestFirst: true,
        limit: PAGE_MESSAGES,
        ...(context.pageParam === null ? {} : { after: context.pageParam }),
      }),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (page) => page.next,
  });

  const turns = useQuery(buildOperationQuery(nixie, 'agent.turns', { threadID, sinceMs: 0 }));
  const entries = (pages.data?.pages ?? []).flatMap((page) => page.entries).toReversed();

  // Only the newest, as many as one read takes.
  const sentIDs = entries
    .filter((entry) => 'sentBy' in entry)
    .map((entry) => entry.messageID)
    .slice(-MOST_MARKED);

  const marks = useQuery({
    ...buildOperationQuery(nixie, 'tasks.read-unwoken', { messageIDs: sentIDs }),
    enabled: sentIDs.length > 0,
    placeholderData: keepPreviousData,
  });

  const hash = useLocation({ select: (location) => location.hash });

  // A page drawn from the cache can lack the message that the link names, so it waits for the read.
  const placeID = pages.isFetchedAfterMount ? pickPlaceMessage(entries, hash) : null;

  // Once for each link, so what comes later doesn't move the page again.
  const shownHash = useRef<string | null>(null);

  const showPlace = useCallback(
    (item: HTMLLIElement | null) => {
      if (item !== null && shownHash.current !== hash) {
        shownHash.current = hash;

        item.scrollIntoView({ block: 'center' });
      }
    },
    [hash],
  );

  const unwoken = new Set<string>(marks.data?.unwoken);

  const notes = useThreadNotes(
    threadID,
    entries.map((entry) => ({
      messageID: entry.messageID,
      atMs: entry.atMs,
      place: entry.who === 'assistant' && !('sentBy' in entry) ? 'in-turn' : 'opens-turn',
    })),
  );

  return (
    <section aria-label="What it read and said" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>What it read and said</h2>
      {pages.isPending ? <p className={pageStyles.muted}>Loading its messages…</p> : null}
      {pages.isError ? (
        <p role="alert">Its messages did not load. {describeCallError(pages.error)}</p>
      ) : null}
      {turns.isError ? (
        <p role="alert">What its turns did, did not load. {describeCallError(turns.error)}</p>
      ) : null}
      {marks.isError ? (
        <p role="alert">
          Which messages woke nobody did not load. {describeCallError(marks.error)}
        </p>
      ) : null}
      {notes.isFailed ? (
        <p role="alert">
          Some changes nixie made did not load.{' '}
          <button className={pageStyles.button} onClick={notes.retry} type="button">
            Load them again
          </button>
        </p>
      ) : null}
      {pages.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={pages.isFetchingNextPage}
          onClick={() => {
            void pages.fetchNextPage();
          }}
          type="button"
        >
          Show earlier messages
        </button>
      ) : null}
      <ol aria-label="Messages" className={timeline}>
        {collectTimeline(entries, turns.data ?? []).map((item) =>
          item.kind === 'turn' ? (
            <TurnLine key={`turn/${item.turn.turnID}`} turn={item.turn} />
          ) : (
            <Fragment key={item.entry.messageID}>
              <EntryItem
                entry={item.entry}
                isUnwoken={unwoken.has(item.entry.messageID)}
                ownTaskID={props.taskID}
                placeRef={item.entry.messageID === placeID ? showPlace : undefined}
              />
              {notes.renderAfter(item.entry.messageID)}
            </Fragment>
          ),
        )}
      </ol>
    </section>
  );
}

interface TurnLineProps {
  readonly turn: TaskTurn;
}

function TurnLine(props: TurnLineProps): ReactNode {
  const turn = props.turn;
  const tools = turn.tools;

  if (turn.endedAtMs !== null && turn.outcome === 'finished' && tools.length === 0) {
    return null;
  }

  return (
    <li className={pageStyles.muted}>
      {tools.length === 0 ? null : (
        <details>
          <summary>{tools.length === 1 ? 'Used 1 tool' : `Used ${tools.length} tools`}</summary>
          <ul>
            {tools.map((tool, index) => (
              <li key={index}>
                {tool.name} — {tool.outcome ?? 'at work'}
              </li>
            ))}
          </ul>
        </details>
      )}
      {turn.endedAtMs === null ? <span role="status">At work…</span> : null}
      {turn.outcome === 'failed' ? <span>This turn failed.</span> : null}
      {turn.outcome === 'interrupted' ? <span>This turn was interrupted.</span> : null}
      {turn.outcome === 'limit' ? <span>This turn stopped at its limit of steps.</span> : null}
    </li>
  );
}

interface EntrySpeakerProps {
  readonly entry: ThreadEntry;
  readonly ownTaskID: string;
}

interface EntryItemProps extends EntrySpeakerProps {
  readonly isUnwoken: boolean;

  // Set on the message that the page opens at.
  readonly placeRef: RefCallback<HTMLLIElement> | undefined;
}

const speaker = css({ display: 'block', fontWeight: 'semibold' });

function EntryItem(props: EntryItemProps): ReactNode {
  const entry = props.entry;
  const nixie = useNixieClient();
  const FileView = useWebModules().find((module) => module.FileView !== undefined)?.FileView;

  // The list cuts a long message, so the page reads the whole of it.
  const whole = useQuery({
    ...buildOperationQuery(nixie, 'threads.read', { messageID: entry.messageID }),
    enabled: entry.isCut,
  });

  const text = whole.data?.entries[0]?.text ?? entry.text;
  const isCut = whole.data === undefined ? entry.isCut : whole.data.next !== null;

  return (
    <li ref={props.placeRef}>
      <strong className={speaker}>
        <EntrySpeaker entry={entry} ownTaskID={props.ownTaskID} />
      </strong>
      {props.isUnwoken ? <p className={pageStyles.muted}>This did not wake its reader.</p> : null}
      {text === null ? (
        <span className={pageStyles.muted}>— forgotten</span>
      ) : (
        <ReplyText text={formatOutsideText(text)} />
      )}
      {isCut ? <p className={pageStyles.muted}>The rest is too long to show here.</p> : null}
      {(entry.fileIDs ?? []).map((file) =>
        FileView === undefined ? null : <FileView file={file} key={file} />,
      )}
    </li>
  );
}

function EntrySpeaker(props: EntrySpeakerProps): ReactNode {
  const entry = props.entry;

  if (!('sentBy' in entry)) {
    return entry.who === 'user' ? 'You' : 'The task';
  }

  if ('feature' in entry.sentBy) {
    return `nixie · ${entry.sentBy.feature}`;
  }

  const [area, taskID] = entry.sentBy.thread.split('/');

  if (taskID === props.ownTaskID) {
    return 'The task';
  }

  return area === 'tasks' && taskID !== undefined ? (
    <Link className={pageStyles.link} params={{ taskID }} to="/tasks/$taskID">
      Another task
    </Link>
  ) : (
    'The conversation'
  );
}
