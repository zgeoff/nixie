import {
  Dot,
  ErrorNote,
  FormDialog,
  Inline,
  List,
  LoadMore,
  Loading,
  MessageBubble,
  Note,
  Pressable,
  Radio,
  Row,
  Stack,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import type { ReadProblemProps } from '../../system/act/read-problem.tsx';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import type { SubjectRef } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import type { ItemOwners } from '../../system/owners/types.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { ReplyText } from '../../system/text/reply-text.tsx';
import type { ThreadLogMessage } from '../../system/timeline/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ChangeStatus } from './change-status.tsx';
import { MESSAGE_SUBJECT_TYPE } from './constants.ts';
import { formatEntrySpeaker } from './format-entry-speaker.ts';
import { formatEntryWords } from './format-entry-words.ts';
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

// The messages before, in and after the moment, where you mark the first and the last to keep.
function EdgePicker(props: EdgePickerProps): ReactNode {
  const moment = props.moment;
  const draft = useMomentDraft({ first: moment.first.subject, last: moment.last.subject });
  const change = useMomentChange('moments.edit', moment, props.onClosed);
  const around = useMessagesAround(moment);
  const owners = useItemOwners();
  const isOutdated = draft.isOutdated && !change.isPending;
  const first = draft.value.first;
  const last = draft.value.last;
  const firstIndex = around.messages.findIndex((message) => isMessage(first, message.messageID));
  const lastIndex = around.messages.findIndex((message) => isMessage(last, message.messageID));
  const hasBoth = firstIndex !== -1 && lastIndex !== -1;
  const isReversed = hasBoth && firstIndex > lastIndex;
  const panel = useRef<HTMLFieldSetElement>(null);
  const opened = useRef(false);

  useLayoutEffect(() => {
    if (!opened.current && !around.isLoading) {
      opened.current = true;
      panel.current?.querySelector<HTMLInputElement>('input[name="first"]:checked')?.focus();
    }
  }, [around.isLoading]);

  return (
    <FormDialog
      canSubmit={
        first !== null &&
        last !== null &&
        !isReversed &&
        !isOutdated &&
        !change.isOff &&
        !around.isLoading &&
        !around.read.isError
      }
      heading="Edit message range"
      isPending={change.isBusy}
      onClose={props.onClosed}
      onSubmit={() => {
        if (first !== null && last !== null) {
          change.send({ momentID: moment.momentID, version: moment.version, first, last });
        }
      }}
      status={
        <>
          {isReversed ? <ErrorNote>The last message comes before the first.</ErrorNote> : null}
          <ChangeStatus change={change} />
        </>
      }
      submitLabel="Save range"
    >
      <p>Choose the first and last messages to keep. The original conversation stays intact.</p>
      {isOutdated ? (
        <MomentDraftConflict onKeepDraft={draft.keepDraft} onTakeLatest={draft.takeLatest} />
      ) : null}
      <ReadProblem read={around.read}>The conversation did not load.</ReadProblem>
      {around.isLoading ? <Loading>Loading messages…</Loading> : null}
      <fieldset className={css({ minWidth: '0' })} ref={panel} disabled={change.isPending}>
        <Stack gap="tight">
          <MoreMessages label="Show earlier messages" read={around.earlier} />
          <List aria-label="Messages to pick from" density="compact">
            {around.messages.map((message, index) => (
              <EdgeRow
                agents={owners.options}
                isIncluded={hasBoth && index >= firstIndex && index <= lastIndex}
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
          </List>
          <MoreMessages label="Show later messages" read={around.later} />
        </Stack>
      </fieldset>
    </FormDialog>
  );
}

type MessagesRead = Pick<
  UseInfiniteQueryResult,
  'error' | 'fetchNextPage' | 'hasNextPage' | 'isFetchNextPageError' | 'isFetchingNextPage'
>;

interface MessagesAround {
  readonly isLoading: boolean;
  readonly messages: readonly ThreadLogMessage[];
  readonly earlier: MessagesRead;
  readonly later: MessagesRead;

  // both directions as one read, apart from a later page that failed
  readonly read: ReadProblemProps['read'];
}

const firstPage: string | null = null;
const earlierMessages = 10;
const laterMessages = 50;

// A moment holds what other threads and features sent too, which the read leaves out unless asked. It
// never gives a message whose sentence its type composes, such as a trigger's.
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

  const failed = [earlier, later].filter((read) => read.isError && !read.isFetchNextPageError);

  return {
    isLoading: earlier.isPending || later.isPending,
    messages: [...before.filter((message) => !seen.has(message.messageID)), ...after],
    earlier,
    later,
    read: {
      isError: failed.length > 0,
      isFetching: failed.some((read) => read.isFetching),
      error: failed[0]?.error,
      refetch: () => Promise.all(failed.map((read) => read.refetch())),
    },
  };
}

function isMessage(edge: SubjectRef | null, messageID: string): boolean {
  return edge?.id === messageID;
}

interface MoreMessagesProps {
  readonly label: string;
  readonly read: MessagesRead;
}

function MoreMessages(props: MoreMessagesProps): ReactNode {
  const read = props.read;

  return read.hasNextPage ? (
    <LoadMore
      failure={
        read.isFetchNextPageError
          ? `These messages did not load. ${describeRequestError(read.error)}`
          : undefined
      }
      isLoading={read.isFetchingNextPage}
      label={props.label}
      onLoad={() => {
        void read.fetchNextPage();
      }}
    />
  ) : null;
}

interface EdgeRowProps {
  readonly agents: ItemOwners['options'];
  readonly threadID: string;
  readonly message: ThreadLogMessage;
  readonly isFirst: boolean;
  readonly isIncluded: boolean;
  readonly isLast: boolean;
  readonly onFirst: (message: SubjectRef) => void;
  readonly onLast: (message: SubjectRef) => void;
}

function EdgeRow(props: EdgeRowProps): ReactNode {
  const message = props.message;
  const modules = useWebModules();
  const subject = { type: MESSAGE_SUBJECT_TYPE, id: message.messageID };

  return (
    <Row
      end={
        <Inline gap="loose">
          <Radio
            isPicked={props.isFirst}
            label="First"
            name="first"
            onPick={() => {
              props.onFirst(subject);
            }}
          />
          <Radio
            isPicked={props.isLast}
            label="Last"
            name="last"
            onPick={() => {
              props.onLast(subject);
            }}
          />
        </Inline>
      }
      facts={
        <>
          <ShownTime atMs={message.atMs} />
          {props.isIncluded ? ' · In the moment' : null}
        </>
      }
      lead={<Dot tone={props.isIncluded ? 'sky' : 'plain'} />}
      title={formatEntrySpeaker(message, props.threadID, props.agents)}
    >
      {message.text !== null && message.who === 'user' ? (
        <MessageBubble>
          <ReplyText text={message.text} preserveLines />
        </MessageBubble>
      ) : (
        <p className={css({ whiteSpace: 'pre-wrap' })}>
          {message.text === null ? 'No text' : formatEntryWords(message, message.text, modules)}
        </p>
      )}
      {message.isCut ? <Note>Partial message</Note> : null}
    </Row>
  );
}
