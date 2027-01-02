import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { MessageBubble } from '../../system/design/message-bubble/message-bubble.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import type { SubjectRef } from '../../system/modules/types.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { ReplyText } from '../../system/text/reply-text.tsx';
import type { ThreadLogMessage } from '../../system/timeline/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MESSAGE_SUBJECT_TYPE } from './constants.ts';
import { formatEntrySpeaker } from './format-entry-speaker.ts';
import { MomentDraftConflict } from './moment-draft-conflict.tsx';
import type { MomentPartProps, MomentRead } from './types.ts';
import { useMomentChange } from './use-moment-change.ts';
import { useMomentDraft } from './use-moment-draft.ts';

export function MomentEdges(props: MomentPartProps): ReactNode {
  const [isMoving, setMoving] = useState(false);

  return (
    <>
      {isMoving ? (
        <EdgePicker
          moment={props.moment}
          onClosed={() => {
            setMoving(false);
          }}
        />
      ) : null}
      <Pressable
        kind="plain"
        size="small"
        label="Edit message range"
        onClick={() => {
          setMoving(true);
        }}
        type="button"
      />
    </>
  );
}

interface EdgePickerProps extends MomentPartProps {
  readonly onClosed: () => void;
}

const rows = css({
  borderColor: 'border.slip',
  borderRadius: 'panelField',
  '& label': {
    minHeight: '44px',
    cursor: 'pointer',
    paddingInline: '3',
    borderRadius: 'round',
    textStyle: 'noteStrong',
  },
  '& label:has(input:checked)': { backgroundColor: 'bright.sky', color: 'text.onBright' },
  borderWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  maxHeight: 'min(50dvh, 30rem)',
  minWidth: '0',
  '& > button': { alignSelf: 'flex-start', flexShrink: '0' },
  overflowY: 'auto',
  padding: '2',
});

// The messages before, in and after the moment, where you mark the first and the last to keep.
function EdgePicker(props: EdgePickerProps): ReactNode {
  const moment = props.moment;
  const draft = useMomentDraft({ first: moment.first.subject, last: moment.last.subject });
  const change = useMomentChange('moments.edit', moment, props.onClosed);
  const around = useMessagesAround(moment);
  const isOutdated = draft.isOutdated && !change.isPending;
  const first = draft.value.first;
  const last = draft.value.last;
  const firstIndex = around.messages.findIndex((message) => isMessage(first, message.messageID));
  const lastIndex = around.messages.findIndex((message) => isMessage(last, message.messageID));
  const reversed = firstIndex !== -1 && lastIndex !== -1 && firstIndex > lastIndex;

  const blocked =
    reversed || isOutdated || change.isOff || around.loading || around.failure !== null;

  const panel = useRef<HTMLFieldSetElement>(null);
  const opened = useRef(false);

  useLayoutEffect(() => {
    if (!opened.current && !around.loading) {
      opened.current = true;
      panel.current?.querySelector<HTMLInputElement>('input[name="first"]:checked')?.focus();
    }
  }, [around.loading]);

  return (
    <ConfirmationDialog
      heading="Edit message range"
      size="form"
      onDismiss={change.isPending ? null : props.onClosed}
    >
      <form
        aria-label="Edit message range"
        className={pageStyles.stack}
        onSubmit={(event) => {
          event.preventDefault();

          if (first !== null && last !== null && !blocked) {
            change.send({ momentID: moment.momentID, version: moment.version, first, last });
          }
        }}
      >
        <p className={pageStyles.muted}>
          Choose the first and last messages to keep. The original conversation stays intact.
        </p>
        {around.failure === null ? null : (
          <p role="alert">
            The conversation did not load. {around.failure}{' '}
            <Pressable label="Try again" kind="plain" size="small" onClick={around.retry} />
          </p>
        )}
        {around.loading ? <p role="status">Loading messages…</p> : null}
        <fieldset ref={panel} disabled={change.isPending} className={rows}>
          {around.showEarlier === null ? null : (
            <Pressable
              kind="plain"
              size="small"
              label="Show earlier messages"
              onClick={around.showEarlier}
              type="button"
            />
          )}
          <ol aria-label="Messages to pick from" className={pageStyles.list}>
            {around.messages.map((message, index) => (
              <EdgeRow
                included={
                  firstIndex !== -1 && lastIndex !== -1 && index >= firstIndex && index <= lastIndex
                }
                isFirst={isMessage(first, message.messageID)}
                isLast={isMessage(last, message.messageID)}
                key={message.messageID}
                message={message}
                threadID={moment.threadID}
                onFirst={(picked) => {
                  draft.change({ first: picked, last });
                }}
                onLast={(picked) => {
                  draft.change({ first, last: picked });
                }}
              />
            ))}
          </ol>
          {around.showLater === null ? null : (
            <Pressable
              kind="plain"
              size="small"
              label="Show later messages"
              onClick={around.showLater}
              type="button"
            />
          )}
        </fieldset>
        {reversed ? <p role="alert">The last message comes before the first.</p> : null}
        {isOutdated ? (
          <MomentDraftConflict onKeepDraft={draft.keepDraft} onTakeLatest={draft.takeLatest} />
        ) : null}
        {change.failure === null ? null : <p role="alert">{change.failure}</p>}
        <PressWait press={change.press} />
        <div className={pageStyles.actions}>
          <Pressable
            kind="sky"
            size="small"
            label="Save range"
            disabled={first === null || last === null || blocked}
            type="submit"
          />
          <Pressable
            kind="plain"
            size="small"
            label="Cancel"
            disabled={change.isPending}
            onClick={props.onClosed}
            type="button"
          />
        </div>
      </form>
    </ConfirmationDialog>
  );
}

interface MessagesAround {
  readonly loading: boolean;
  readonly messages: readonly ThreadLogMessage[];

  // null when there are no more that way
  readonly showEarlier: (() => void) | null;
  readonly showLater: (() => void) | null;
  readonly failure: string | null;
  readonly retry: () => void;
}

const firstPage: string | null = null;
const earlierMessages = 10;
const laterMessages = 50;

// A moment holds what tasks and features sent too, which the read leaves out unless asked. It never
// gives a message whose sentence its type composes, such as a trigger's.
const SPEAKERS = ['user', 'assistant', 'others'] as const;

// Reads forward from the moment's first message, and back from it, so a long silence on either side
// hides nothing.
function useMessagesAround(moment: MomentRead): MessagesAround {
  const nixie = useNixieClient();

  // where the moment began when the picker opened, so a change elsewhere moves no message
  const [startMs] = useState(moment.first.atMs ?? moment.keptAtMs);
  const place = { threadID: moment.threadID, startMs };

  const earlier = useInfiniteQuery({
    queryKey: [...buildOperationKey('threads.read'), place, 'earlier'],
    queryFn: (context) =>
      runRead(nixie, 'threads.read', {
        threadID: moment.threadID,
        to: startMs,
        newestFirst: true,
        include: [...SPEAKERS],
        limit: earlierMessages,
        ...(context.pageParam === null ? {} : { after: context.pageParam }),
      }),
    initialPageParam: firstPage,
    gcTime: 0,
    getNextPageParam: (page) => page.next ?? undefined,
  });

  const later = useInfiniteQuery({
    queryKey: [...buildOperationKey('threads.read'), place, 'later'],
    queryFn: (context) =>
      runRead(nixie, 'threads.read', {
        threadID: moment.threadID,
        from: startMs,
        include: [...SPEAKERS],
        limit: laterMessages,
        ...(context.pageParam === null ? {} : { after: context.pageParam }),
      }),
    initialPageParam: firstPage,
    gcTime: 0,
    getNextPageParam: (page) => page.next ?? undefined,
  });

  const before = (earlier.data?.pages.flatMap((page) => page.entries) ?? [])
    .filter((entry) => 'messageID' in entry)
    .toReversed();

  const after = (later.data?.pages.flatMap((page) => page.entries) ?? []).filter(
    (entry) => 'messageID' in entry,
  );

  // both reads give a message written at the very start
  const seen = new Set(after.map((message) => message.messageID));

  const error = earlier.error ?? later.error;

  return {
    loading: earlier.isPending || later.isPending,
    messages: [...before.filter((message) => !seen.has(message.messageID)), ...after],
    showEarlier: earlier.hasNextPage
      ? () => {
          void earlier.fetchNextPage();
        }
      : null,
    showLater: later.hasNextPage
      ? () => {
          void later.fetchNextPage();
        }
      : null,
    retry: () => {
      if (earlier.isFetchNextPageError) {
        void earlier.fetchNextPage();
      } else if (earlier.isError) {
        void earlier.refetch();
      }

      if (later.isFetchNextPageError) {
        void later.fetchNextPage();
      } else if (later.isError) {
        void later.refetch();
      }
    },
    failure: error === null ? null : describeRequestError(error),
  };
}

function isMessage(edge: SubjectRef | null, messageID: string): boolean {
  return edge?.type === MESSAGE_SUBJECT_TYPE && edge.id === messageID;
}

interface EdgeRowProps {
  readonly threadID: string;
  readonly message: ThreadLogMessage;
  readonly isFirst: boolean;
  readonly included: boolean;
  readonly isLast: boolean;
  readonly onFirst: (message: SubjectRef) => void;
  readonly onLast: (message: SubjectRef) => void;
}

function EdgeRow(props: EdgeRowProps): ReactNode {
  const message = props.message;
  const subject = { type: MESSAGE_SUBJECT_TYPE, id: message.messageID };
  const words = message.text === null ? 'Forgotten' : formatOutsideText(message.text);

  return (
    <li
      className={css({
        display: 'grid',
        gap: '2',
        minWidth: '0',
        gridTemplateColumns: 'minmax(0,1fr)',
        borderInlineStartWidth: '3px',
        borderColor: 'transparent',
        padding: '2',
        overflowWrap: 'anywhere',
        '&[data-included]': { borderColor: 'bright.sky', backgroundColor: 'bg.slip' },
      })}
      data-included={props.included || undefined}
    >
      <span className={pageStyles.muted}>
        {formatEntrySpeaker(message, props.threadID)} · <ShownTime atMs={message.atMs} />
      </span>
      {message.text !== null && message.who === 'user' ? (
        <MessageBubble>
          <ReplyText text={message.text} preserveLines />
        </MessageBubble>
      ) : (
        <span className={css({ whiteSpace: 'pre-wrap' })}>{words}</span>
      )}
      {message.isCut ? <span className={pageStyles.muted}>Partial message</span> : null}
      <span className={pageStyles.actions}>
        <label className={pageStyles.check}>
          <input
            checked={props.isFirst}
            name="first"
            onChange={() => {
              props.onFirst(subject);
            }}
            type="radio"
          />
          First
        </label>
        <label className={pageStyles.check}>
          <input
            checked={props.isLast}
            name="last"
            onChange={() => {
              props.onLast(subject);
            }}
            type="radio"
          />
          Last
        </label>
      </span>
    </li>
  );
}
