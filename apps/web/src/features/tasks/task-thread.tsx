import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useLocation } from '@tanstack/react-router';
import type { ReactNode, RefCallback } from 'react';
import { Fragment, useCallback, useEffect, useRef } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { useShownThread } from '../../system/live/use-shown-thread.ts';
import { useWorkingLine } from '../../system/live/use-working-line.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { isModelText } from '../../system/text/is-model-text.ts';
import { ReplyText } from '../../system/text/reply-text.tsx';
import { useThreadNotes } from '../../system/timeline/use-thread-notes.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { collectTimeline } from './collect-timeline.ts';
import { THREAD_SUBJECT_TYPE } from './constants.ts';
import { LoadFailure } from './load-failure.tsx';
import { OtherTaskLink } from './other-task-link.tsx';
import { parsePlaceHash } from './parse-place-hash.ts';
import { pickPlaceMessage } from './pick-place-message.ts';
import { TurnTool } from './turn-tool.tsx';
import type { TaskTurn, ThreadEntry } from './types.ts';
import { useSentActions } from './use-sent-actions.ts';

export interface TaskThreadProps {
  readonly taskID: string;
  readonly threadID: string;

  // Whether the task works in this thread. A held task keeps its turn open and does nothing in it.
  readonly isAtWork: boolean;
}

const PAGE_MESSAGES = 50;
const FIRST_PAGE: string | null = null;
const timeline = css({ display: 'flex', flexDirection: 'column', gap: '3' });
const speaker = css({ display: 'block', fontWeight: 'semibold' });
const words = css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' });

// What a task read and said, with what each of its turns did, oldest first.
export function TaskThread(props: TaskThreadProps): ReactNode {
  const threadID = props.threadID;
  const nixie = useNixieClient();
  const line = useWorkingLine(threadID);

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

  const received = (pages.data?.pages ?? [])
    .flatMap((page) => page.entries)
    .filter((entry) => 'messageID' in entry)
    .toReversed();

  const hash = useLocation({ select: (location) => location.hash });
  const placeAtMs = parsePlaceHash(hash);
  const sinceMs = received[0]?.atMs ?? null;
  const hasEarlier = pages.hasNextPage;
  const exact = received.findLast((entry) => entry.atMs === placeAtMs);

  const linked =
    hasEarlier &&
    exact === undefined &&
    placeAtMs !== null &&
    sinceMs !== null &&
    placeAtMs >= sinceMs
      ? placeAtMs
      : undefined;

  const sent = useSentActions(threadID, sinceMs, linked);

  // A message lives on its receiver's thread. Its last ruling gives the time it went, even
  // when an approval kept it waiting.
  const actions = sinceMs === null || sent.isError ? [] : (sent.data ?? []);

  const outgoing = actions.flatMap((record) => {
    const fields = record.summary?.fields ?? [];
    const text = fields.find((field) => field.label === 'Message')?.value;
    const message = record.sources.find((source) => source.type === 'threads.message');

    if (
      record.result !== 'done' ||
      text === undefined ||
      message === undefined ||
      fields.some((field) => field.label === 'Task') ||
      !record.cause.some(
        (subject) => subject.type === THREAD_SUBJECT_TYPE && subject.id === threadID,
      )
    ) {
      return [];
    }

    return [
      {
        who: 'to-conversation' as const,
        messageID: message.id,
        atMs: record.rulings.at(-1)?.atMs ?? record.atMs,
        text,
      },
    ];
  });

  const entries = [...received, ...outgoing].toSorted((left, right) => left.atMs - right.atMs);

  // A time can name messages in both directions. Prefer the original thread entry, even
  // when the read of the task's actions failed.
  const canPlace =
    placeAtMs !== null &&
    pages.isFetchedAfterMount &&
    (exact !== undefined || sinceMs === null || placeAtMs < sinceMs || sent.isFetchedAfterMount);

  const placeID = canPlace
    ? (exact?.messageID ?? pickPlaceMessage({ entries, hasEarlier }, placeAtMs))
    : null;

  // A failed read stops the search, until you load it again.
  const isSeeking = canPlace && placeID === null && hasEarlier && !pages.isError;
  const isFetching = pages.isFetching;
  const fetchNextPage = pages.fetchNextPage;

  useEffect(() => {
    if (isSeeking && !isFetching) {
      void fetchNextPage();
    }
  }, [isSeeking, isFetching, fetchNextPage]);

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

  const notes = useThreadNotes(
    threadID,
    received.map((entry) => ({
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
        <LoadFailure
          error={pages.error}
          onRetry={() => {
            void pages.refetch();
          }}
          sentence="Its messages did not load."
        />
      ) : null}
      {turns.isError ? (
        <LoadFailure
          error={turns.error}
          onRetry={() => {
            void turns.refetch();
          }}
          sentence="What its turns did, did not load."
        />
      ) : null}
      {sinceMs !== null && sent.isError ? (
        <LoadFailure
          error={sent.error}
          onRetry={() => {
            void sent.refetch();
          }}
          sentence="The messages it sent did not load."
        />
      ) : null}
      {notes.isFailed ? (
        <p role="alert">
          Some changes nixie made did not load.{' '}
          <button className={pageStyles.button} onClick={notes.retry} type="button">
            Load them again
          </button>
        </p>
      ) : null}
      {isSeeking ? (
        <p className={pageStyles.muted}>Looking for the message that the link names…</p>
      ) : null}
      {hasEarlier ? (
        <button
          className={pageStyles.button}
          disabled={pages.isFetchingNextPage}
          onClick={() => {
            void fetchNextPage();
          }}
          type="button"
        >
          Show earlier messages
        </button>
      ) : null}
      <ol aria-label="Messages" className={timeline}>
        {collectTimeline(entries, turns.data ?? []).map((item) => {
          if (item.kind === 'turn') {
            return (
              <TurnLine
                isAtWork={props.isAtWork}
                key={`turn/${item.turn.turnID}`}
                line={line}
                turn={item.turn}
              />
            );
          }

          if (item.entry.who === 'to-conversation') {
            return (
              <li
                key={item.entry.messageID}
                ref={item.entry.messageID === placeID ? showPlace : undefined}
              >
                <strong className={speaker}>To the conversation</strong>
                <span className={words}>{item.entry.text}</span>
              </li>
            );
          }

          return (
            <Fragment key={item.entry.messageID}>
              <EntryItem
                entry={item.entry}
                ownTaskID={props.taskID}
                placeRef={item.entry.messageID === placeID ? showPlace : undefined}
              />
              {notes.renderAfter(item.entry.messageID)}
            </Fragment>
          );
        })}
      </ol>
    </section>
  );
}

interface TurnLineProps {
  readonly turn: TaskTurn;
  readonly isAtWork: boolean;

  // what the task is doing now in a long turn, or null for none
  readonly line: string | null;
}

function TurnLine(props: TurnLineProps): ReactNode {
  const turn = props.turn;
  const tools = turn.tools;
  const isAtWork = turn.endedAtMs === null && props.isAtWork;
  const hasEndedWell = turn.outcome === 'finished' || turn.outcome === null;

  if (tools.length === 0 && !isAtWork && hasEndedWell) {
    return null;
  }

  return (
    <li className={pageStyles.muted}>
      {tools.length === 0 ? null : (
        <details>
          <summary>{tools.length === 1 ? 'Used 1 tool' : `Used ${tools.length} tools`}</summary>
          <ul>
            {tools.map((tool, index) => (
              <TurnTool key={index} tool={tool} />
            ))}
          </ul>
        </details>
      )}
      {isAtWork ? <span role="status">{props.line ?? 'At work…'}</span> : null}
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
  // Set on the message that the page opens at.
  readonly placeRef: RefCallback<HTMLLIElement> | undefined;
}

function EntryItem(props: EntryItemProps): ReactNode {
  const entry = props.entry;
  const nixie = useNixieClient();
  const FileView = useWebModules().find((module) => module.FileView !== undefined)?.FileView;

  // The list cuts a long message, so the page reads the whole of it.
  const whole = useQuery({
    ...buildOperationQuery(nixie, 'threads.read', { messageID: entry.messageID }),
    enabled: entry.isCut,
  });

  // A forgotten message has no words in the list, and a whole read that fails keeps the old ones.
  const page = entry.text === null ? undefined : whole.data;
  const message = page?.entries.find((candidate) => 'messageID' in candidate);
  const text = message === undefined ? entry.text : message.text;
  const isCut = page === undefined ? entry.isCut : page.next !== null;

  return (
    <li ref={props.placeRef}>
      <strong className={speaker}>
        <EntrySpeaker entry={entry} ownTaskID={props.ownTaskID} />
      </strong>
      {text === null ? (
        <span className={pageStyles.muted}>— forgotten</span>
      ) : (
        <EntryText entry={entry} text={text} />
      )}
      {text !== null && isCut ? (
        <p className={pageStyles.muted}>The rest is too long to show here.</p>
      ) : null}
      {(text === null ? [] : (entry.fileIDs ?? [])).map((file) =>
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

  if ('reminderID' in entry.sentBy) {
    return 'nixie · reminder';
  }

  const threadID = entry.sentBy.thread;

  if (threadID === undefined) {
    return 'nixie';
  }

  const [area, taskID] = threadID.split('/');

  if (taskID === props.ownTaskID) {
    return 'The task';
  }

  return area === 'tasks' && taskID !== undefined ? (
    <OtherTaskLink place={{ threadID, atMs: entry.atMs }} taskID={taskID} />
  ) : (
    'The conversation'
  );
}

interface EntryTextProps {
  readonly entry: ThreadEntry;
  readonly text: string;
}

// Words that the model didn't write show as they came, so a code keeps its stars and a link shows its
// address.
function EntryText(props: EntryTextProps): ReactNode {
  const entry = props.entry;
  const isFromThread = 'sentBy' in entry ? 'thread' in entry.sentBy : entry.who === 'assistant';

  if (isModelText({ text: props.text, isFromThread })) {
    return <ReplyText text={props.text} />;
  }

  const text = entry.who === 'user' ? props.text : formatOutsideText(props.text);

  return <span className={words}>{text}</span>;
}
