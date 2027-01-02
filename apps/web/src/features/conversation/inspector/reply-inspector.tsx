import {
  ErrorNote,
  List,
  Note,
  Pressable,
  SidePanel,
  TextAction,
  TextArea,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { ShownTime } from '../../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../../system/text/format-outside-text.ts';
import { toMessageAnchor } from '../to-message-anchor.ts';
import { ToolItem } from '../turns/tool-item.tsx';
import { TranscriptCall } from '../turns/transcript-call.tsx';
import type { Message, ThreadID } from '../types.ts';
import { EvidenceRow } from './evidence-row.tsx';
import { RequestInputPane } from './request-input-pane.tsx';
import type { InspectionSelection, ReadInspectedInput, ReplyDetails } from './types.ts';
import { useReplyHighlight } from './use-reply-highlight.ts';

interface ReplyInspectorProps {
  readonly reply: ReplyDetails;
  readonly replies: readonly ReplyDetails[];
  readonly threadID: ThreadID;
  readonly messages: readonly Message[] | undefined;
  readonly read: ReadInspectedInput;
  readonly revision: string | number | undefined;
  readonly onClose: () => void;
  readonly onMove: (messageID: string) => void;
}

// a picture of what went into the reply, in the order it happened
const strip = css({
  borderBottomWidth: '2px',
  borderColor: 'border.ground',
  display: 'flex',
  flexShrink: 0,
  gap: '3px',
});

const block = css({
  backgroundColor: 'bright.sky',
  borderColor: 'border.block',
  borderRadius: '5px',
  borderWidth: 'thin',
  flex: '1',
  height: '14px',
  maxWidth: '48px',
  minWidth: '0',
  '&[data-tone=yellow]': { backgroundColor: 'bright.yellow' },
  '&[data-tone=plain]': { backgroundColor: 'bright.blank' },
  '&[data-tone=failed]': {
    backgroundColor: 'transparent',
    borderColor: 'text.muted',
    borderStyle: 'dashed',
  },
});

const words = css({
  lineClamp: '2',
  textStyle: 'note',
  'dialog[data-side] &': { display: 'none' },
});

export function ReplyInspector(props: ReplyInspectorProps): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);
  const start = useRef<HTMLDivElement>(null);
  const direction = useRef<'earlier' | 'later' | null>(null);
  const [side, setSide] = useState<'left' | 'right' | null>(null);
  const [view, setView] = useState(() => buildFirstView(props.reply.messageID));
  const entry = props.reply;
  const turn = entry.turn;
  const name = `How ${entry.name} answered`;

  const copy = useMutation({
    mutationFn: () => navigator.clipboard.writeText(JSON.stringify(turn, null, 2)),
    onError: () => {
      setView({ ...view, isRaw: true });
    },
  });

  useLayoutEffect(() => {
    if (direction.current === null) {
      return;
    }

    const preferred = ref.current?.querySelector<HTMLButtonElement>(
      `button[data-direction="${direction.current}"]:not([disabled])`,
    );

    const target =
      preferred ??
      ref.current?.querySelector<HTMLButtonElement>('button[data-direction]:not([disabled])');

    start.current?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
    direction.current = null;
  }, [props.reply.messageID]);

  const move = (messageID: string): void => {
    direction.current =
      props.replies.findIndex((item) => item.messageID === messageID) <
      props.replies.indexOf(props.reply)
        ? 'earlier'
        : 'later';

    const target = ref.current?.parentElement?.querySelector(
      `#${CSS.escape(toMessageAnchor(messageID))}`,
    );

    target?.scrollIntoView({ block: 'nearest' });
    setView(buildFirstView(messageID));

    copy.reset();
    props.onMove(messageID);
  };

  useReplyHighlight(ref, props.reply.messageID);

  useLayoutEffect(() => {
    const element = ref.current;

    // Leave the conversation at its reading position. On a desktop with a thread list the
    // space next to a reply is often on the left. On a wider display both sides fit.
    const frame = element?.parentElement;
    const list = frame?.querySelector('ol[aria-label="Conversation"]');

    const place = (): void => {
      if (element === null || list === null || list === undefined) {
        return;
      }

      const bounds = list.getBoundingClientRect();
      const needed = element.offsetWidth + 24;
      const left = bounds.left >= needed ? 'left' : null;
      const hasRoomRight = document.documentElement.clientWidth - bounds.right >= needed;
      const next = hasRoomRight ? 'right' : left;

      setSide(next);
    };

    const observer = new ResizeObserver(place);

    place();

    observer.observe(document.documentElement);

    if (frame !== undefined && frame !== null) {
      observer.observe(frame);
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  const position = props.replies.indexOf(entry);
  const earlier = props.replies[position - 1];
  const later = props.replies[position + 1];
  const message = props.messages?.find((item) => item.messageID === entry.messageID);
  const opened = view.opened;
  const selection = view.selection;

  const elapsedSeconds =
    turn.endedAtMs === null ? null : Math.max(0, turn.endedAtMs - turn.startedAtMs) / 1000;

  const copied = copy.isSuccess ? 'Copied' : null;
  const count = entry.tools.length;
  const toolCount = count === 1 ? '1 tool call' : `${count} tool calls`;

  const groups = [
    ...entry.shown.map((part) => `shown-${part.view.namespace}`),
    ...(count === 0 ? [] : ['tools']),
    ...entry.tools.map((_, index) => `call-${index}`),
    'input',
  ];

  const allOpen = groups.every((group) => opened.has(group));

  const toggle = (key: string): void => {
    const next = new Set(opened);

    if (!next.delete(key)) {
      next.add(key);
    }

    setView({
      ...view,
      opened: next,
      selection: key === 'input' ? buildFirstView(entry.messageID).selection : selection,
    });
  };

  const inputOpen = opened.has('input');
  const context = turn.context;
  const inputAction = inputOpen ? 'Hide model input' : 'Inspect model input';

  const inputTitle =
    context === null
      ? inputAction
      : `${context.tokens.toLocaleString()} of ${context.window.toLocaleString()} context tokens`;

  const inputLabel = context === null ? inputAction : `${inputAction} · ${inputTitle}`;

  const blocks = [
    ...entry.shown.flatMap((part) => part.items.map(() => 'yellow')),
    ...entry.tools.map((tool) =>
      (tool.record?.result ?? tool.outcome) === 'failed' ? 'failed' : 'sky',
    ),
    ...(context === null ? [] : ['plain']),
  ];

  return (
    <SidePanel
      actions={
        <>
          <Pressable
            aria-label={view.isRaw ? 'Show reply details' : 'Show raw turn record'}
            aria-pressed={view.isRaw}
            icon="code"
            kind="plain"
            onClick={() => {
              setView({ ...view, isRaw: !view.isRaw });

              copy.reset();
            }}
            shape="round"
            size="small"
          />
          <Pressable
            aria-label="Copy turn record"
            disabled={copy.isPending}
            icon="copy"
            kind="plain"
            onClick={() => {
              copy.mutate();
            }}
            shape="round"
            size="small"
          />
        </>
      }
      closeLabel="Close reply details"
      facts={
        <>
          {elapsedSeconds === null ? null : <p>Took {elapsedSeconds.toFixed(1)} seconds</p>}
          <p>
            Started <ShownTime atMs={turn.startedAtMs} />
          </p>
          {message?.agentLabel === undefined ? null : <p>Answered by {message.agentLabel}</p>}
        </>
      }
      footer={
        <>
          <Pressable
            aria-label="Earlier"
            data-direction="earlier"
            disabled={earlier === undefined}
            icon="up"
            kind="plain"
            onClick={() => {
              if (earlier !== undefined) {
                move(earlier.messageID);
              }
            }}
            shape="round"
            size="small"
          />
          <Pressable
            aria-label="Later"
            data-direction="later"
            disabled={later === undefined}
            icon="down"
            kind="plain"
            onClick={() => {
              if (later !== undefined) {
                move(later.messageID);
              }
            }}
            shape="round"
            size="small"
          />
          <div className={css({ marginInlineEnd: 'auto' })}>
            <Note aria-live="polite">
              {position + 1} of {props.replies.length}
            </Note>
          </div>
          {view.isRaw ? null : (
            <TextAction
              onClick={() => {
                const next = allOpen
                  ? buildFirstView(entry.messageID)
                  : { ...view, opened: new Set(groups) };

                setView(next);
              }}
              size="note"
            >
              {allOpen ? 'Close all' : 'Open all'}
            </TextAction>
          )}
        </>
      }
      heading={name}
      onClose={props.onClose}
      panelRef={ref}
      placement={{ kind: 'beside', side }}
    >
      <div ref={start} />
      {copied === null ? null : <Note role="status">{copied}</Note>}
      {copy.isError ? (
        <ErrorNote>
          Your browser did not copy the turn. Select the record below to copy it.
        </ErrorNote>
      ) : null}
      {blocks.length === 0 ? null : (
        <div aria-hidden="true" className={strip}>
          {blocks.slice(0, 32).map((tone, index) => (
            <span className={block} data-tone={tone} key={index} />
          ))}
        </div>
      )}
      {view.isRaw ? (
        <TextArea
          font="code"
          label="Turn record"
          labelPlacement="hidden"
          readOnly
          rows={18}
          value={JSON.stringify(turn, null, 2)}
        />
      ) : (
        <div>
          {message?.state === 'present' && message.text !== '' ? (
            <p className={words}>{formatOutsideText(message.text)}</p>
          ) : null}
          <List density="compact" key={entry.messageID}>
            {entry.shown.map((part) => {
              const key = `shown-${part.view.namespace}`;

              return (
                <EvidenceRow
                  isOpen={opened.has(key)}
                  key={key}
                  onToggle={() => {
                    toggle(key);
                  }}
                  title={part.view.formatCount(part.items.length)}
                  tone="yellow"
                >
                  <part.view.View
                    items={part.items}
                    threadID={entry.inboxID}
                    untilMs={turn.endedAtMs}
                  />
                </EvidenceRow>
              );
            })}
            {count === 0 ? null : (
              <EvidenceRow
                isOpen={opened.has('tools')}
                onToggle={() => {
                  toggle('tools');
                }}
                title={toolCount}
                tone="sky"
              >
                <ol aria-label="Tools">
                  {entry.tools.map((tool, index) => (
                    <ToolItem
                      expanded={opened.has(`call-${index}`)}
                      key={`${index}-${tool.actionID ?? ''}`}
                      onExpand={() => {
                        toggle(`call-${index}`);
                      }}
                      order={index + 1}
                      tool={tool}
                      transcript={
                        tool.actionID === null ? (
                          <TranscriptCall inboxID={entry.inboxID} index={index} turn={turn} />
                        ) : undefined
                      }
                    />
                  ))}
                </ol>
              </EvidenceRow>
            )}
            <EvidenceRow
              isOpen={inputOpen}
              label={inputLabel}
              onToggle={() => {
                toggle('input');
              }}
              title={inputTitle}
              tone="plain"
            >
              <RequestInputPane
                key={JSON.stringify([props.revision, selection])}
                messages={props.messages}
                onPick={(turnID, requestID) => {
                  setView({ ...view, selection: { kind: 'request', turnID, requestID } });
                }}
                read={props.read}
                selection={selection}
                threadID={props.threadID}
              />
            </EvidenceRow>
          </List>
        </div>
      )}
    </SidePanel>
  );
}

interface ReplyView {
  readonly isRaw: boolean;
  readonly opened: ReadonlySet<string>;
  readonly selection: InspectionSelection;
}

function buildFirstView(messageID: string): ReplyView {
  return { isRaw: false, opened: new Set(), selection: { kind: 'reply', messageID } };
}
