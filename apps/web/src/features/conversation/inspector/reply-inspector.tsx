import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { css } from '../../../styled-system/css';
import { TextAction } from '../../../system/design/text-action/text-action.tsx';
import { ShownTime } from '../../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../../system/text/format-outside-text.ts';
import { toMessageAnchor } from '../to-message-anchor.ts';
import { ToolItem } from '../turns/tool-item.tsx';
import { TranscriptCall } from '../turns/transcript-call.tsx';
import type { Message, ThreadID } from '../types.ts';
import { EvidenceRow } from './evidence-row.tsx';
import { InspectorButton } from './inspector-button.tsx';
import { RequestInputPane } from './request-input-pane.tsx';
import { TurnRecord } from './turn-record.tsx';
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

const dialog = css({
  backgroundColor: 'bg.card',
  borderRadius: { base: '24px 24px 0 0', md: '24px' },
  borderColor: 'border.slip',
  borderWidth: 'block',
  boxShadow: '5px 5px 0 {colors.bg.slip}',
  overflow: 'hidden',
  color: 'text',
  flexDirection: 'column',
  inset: { base: 'auto 0 0', md: '0' },
  margin: { base: '0 auto', md: 'auto' },
  maxHeight: { base: '82dvh', md: 'calc(100dvh - 2rem)' },
  maxWidth: '100vw',
  overflowWrap: 'anywhere',
  width: { base: 'full', md: 'clamp(20rem, 30vw, 26rem)' },
  '&[data-side=left]': { marginLeft: '16px' },
  '&[data-side=right]': { marginRight: '16px' },
  '&[open]': { display: 'flex' },
  '&::backdrop': { backgroundColor: 'rgb(0 0 0 / 0.44)', clipPath: 'var(--reply-cutout, none)' },
});

export function ReplyInspector(props: ReplyInspectorProps): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);
  const name = `How ${props.reply.name} answered`;
  const direction = useRef<'earlier' | 'later' | null>(null);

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
    props.onMove(messageID);
  };

  useReplyHighlight(ref, props.reply.messageID);

  useLayoutEffect(() => {
    const element = ref.current;

    if (element !== null && !element.open) {
      element.showModal();
    }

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

      if (document.documentElement.clientWidth - bounds.right >= needed) {
        element.dataset['side'] = 'right';
      } else if (bounds.left >= needed) {
        element.dataset['side'] = 'left';
      } else {
        delete element.dataset['side'];
      }
    };

    const observer = new ResizeObserver(place);

    place();

    observer.observe(document.documentElement);

    if (frame !== undefined && frame !== null) {
      observer.observe(frame);
    }

    return () => {
      observer.disconnect();
      element?.close();
    };
  }, []);

  return (
    <dialog
      aria-label={name}
      className={dialog}
      ref={ref}
      onCancel={props.onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          const bounds = event.currentTarget.getBoundingClientRect();

          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          ) {
            props.onClose();
          }
        }
      }}
    >
      <ReplyCard {...props} key={props.reply.messageID} onMove={move} />
    </dialog>
  );
}

const bar = css({
  '& button': { flexShrink: '0', whiteSpace: 'nowrap' },
  alignItems: 'center',
  backgroundColor: 'bg.card',
  display: 'flex',
  flexShrink: '0',
  gap: '2',
  justifyContent: 'space-between',
  paddingBlock: '3',
  paddingInline: { base: '4', md: '5' },
  '&:is(footer)': {
    borderTopWidth: '1px',
    borderColor: 'border.hairline',
    paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
  },
});

const body = css({
  minHeight: '0',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  paddingInline: { base: '4', md: '5' },
  textStyle: 'listWords',
  scrollbarWidth: 'thin',
  _phone: { textStyle: 'listWordsPhone' },
});

function ReplyCard(props: ReplyInspectorProps): ReactNode {
  const position = props.replies.indexOf(props.reply);
  const earlier = props.replies[position - 1];
  const later = props.replies[position + 1];
  const entry = props.reply;
  const turn = entry.turn;
  const message = props.messages?.find((item) => item.messageID === entry.messageID);
  const name = `How ${entry.name} answered`;

  const elapsedSeconds =
    turn.endedAtMs === null ? null : Math.max(0, turn.endedAtMs - turn.startedAtMs) / 1000;

  const [raw, setRaw] = useState(false);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  const [selection, setSelection] = useState<InspectionSelection>({
    kind: 'reply',
    messageID: entry.messageID,
  });

  const copy = useMutation({
    mutationFn: () => navigator.clipboard.writeText(JSON.stringify(turn, null, 2)),
    onError: () => {
      setRaw(true);
    },
  });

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

    if (key === 'input' && !next.has(key)) {
      setSelection({ kind: 'reply', messageID: entry.messageID });
    }

    setOpened(next);
  };

  const inputOpen = opened.has('input');
  const rawLabel = raw ? 'Show reply details' : 'Show raw turn record';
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
    ...(context === null ? [] : ['blank']),
  ];

  return (
    <>
      <header
        className={css({
          display: 'flex',
          alignItems: 'center',
          paddingTop: '4',
          paddingInline: '4',
          gap: '1',
          paddingBottom: '3',
          flexShrink: 0,
        })}
      >
        <div className={css({ minWidth: '0', marginRight: 'auto' })}>
          <h2
            title={name}
            className={css({
              fontFamily: 'name',
              fontWeight: 'bold',
              fontSize: 'clamp(17px,5vw,21px)',
              lineHeight: 1.14,
              lineClamp: '2',
            })}
          >
            {name}
          </h2>
          {elapsedSeconds === null ? null : (
            <p className={css({ textStyle: 'note', color: 'textMuted', marginTop: '1' })}>
              Took {elapsedSeconds.toFixed(1)} seconds
            </p>
          )}
        </div>
        <InspectorButton symbol="close" label="Close reply details" onClick={props.onClose} />
        <InspectorButton
          symbol="raw"
          label={rawLabel}
          aria-pressed={raw}
          onClick={() => {
            setRaw(!raw);

            copy.reset();
          }}
        />
        <InspectorButton
          symbol="copy"
          label="Copy turn record"
          disabled={copy.isPending}
          onClick={() => {
            copy.mutate();
          }}
        />
      </header>
      {copy.isSuccess ? (
        <p
          role="status"
          className={css({
            paddingInline: '5',
            textStyle: 'note',
            color: 'textMuted',
            paddingBottom: '2',
          })}
        >
          Copied
        </p>
      ) : null}
      {copy.isError ? (
        <p role="alert" className={css({ paddingInline: '5', fontSize: 'sm', paddingBottom: '2' })}>
          Your browser couldn’t copy the turn. Select the record below to copy it.
        </p>
      ) : null}
      {blocks.length === 0 ? null : (
        <div
          aria-hidden="true"
          className={css({
            marginInline: '5',
            marginBottom: '3',
            display: 'flex',
            gap: '3px',
            borderBottomWidth: '2px',
            borderColor: 'border.ground',
            flexShrink: 0,
          })}
        >
          {blocks.slice(0, 32).map((tone, index) => (
            <span
              key={index}
              data-tone={tone}
              className={css({
                height: '14px',
                minWidth: '0',
                flex: '1',
                borderRadius: '5px',
                borderWidth: 'thin',
                borderColor: 'border.block',
                backgroundColor: 'bright.sky',
                '&[data-tone=yellow]': { backgroundColor: 'bright.yellow' },
                '&[data-tone=blank]': { backgroundColor: 'bright.blank' },
                '&[data-tone=failed]': {
                  backgroundColor: 'transparent',
                  borderStyle: 'dashed',
                  borderColor: 'textMuted',
                },
              })}
            />
          ))}
        </div>
      )}
      {raw ? (
        <div className={body}>
          <TurnRecord turn={turn} />
        </div>
      ) : (
        <div className={body}>
          {message?.state === 'present' && message.text !== '' ? (
            <p
              className={css({
                lineClamp: '2',
                fontSize: 'sm',
                marginBottom: '3',
                'dialog[data-side] &': { display: 'none' },
              })}
            >
              {formatOutsideText(message.text)}
            </p>
          ) : null}
          {entry.shown.map((part) => {
            const key = `shown-${part.view.namespace}`;
            const label = part.view.formatCount(part.items.length);

            return (
              <EvidenceRow
                key={key}
                title={label}
                label={label}
                tone="yellow"
                expanded={opened.has(key)}
                onToggle={() => {
                  toggle(key);
                }}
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
              title={toolCount}
              label={toolCount}
              tone="sky"
              expanded={opened.has('tools')}
              onToggle={() => {
                toggle('tools');
              }}
            >
              <ol aria-label="Tools">
                {entry.tools.map((tool, index) => (
                  <ToolItem
                    key={`${index}-${tool.actionID ?? ''}`}
                    order={index + 1}
                    tool={tool}
                    transcript={
                      tool.actionID === null ? (
                        <TranscriptCall turn={turn} inboxID={entry.inboxID} index={index} />
                      ) : undefined
                    }
                    expanded={opened.has(`call-${index}`)}
                    onExpand={() => {
                      toggle(`call-${index}`);
                    }}
                  />
                ))}
              </ol>
            </EvidenceRow>
          )}
          <EvidenceRow
            label={inputLabel}
            title={inputTitle}
            tone="blank"
            expanded={inputOpen}
            onToggle={() => {
              toggle('input');
            }}
          >
            <RequestInputPane
              key={JSON.stringify([props.revision, selection])}
              selection={selection}
              read={props.read}
              threadID={props.threadID}
              messages={props.messages}
              onPick={(turnID, requestID) => {
                setSelection({ kind: 'request', turnID, requestID });
              }}
            />
          </EvidenceRow>
        </div>
      )}
      <div
        className={css({
          display: 'flex',
          gap: '3',
          alignItems: 'center',
          paddingInline: '5',
          paddingBlock: '2',
          borderTopWidth: '1px',
          borderColor: 'border.hairline',
          fontSize: 'sm',
          color: 'textMuted',
        })}
      >
        <div>
          <p className={css({ fontSize: 'xs', paddingBottom: '1' })}>Started</p>
          <span className={css({ color: 'text' })}>
            <ShownTime atMs={turn.startedAtMs} />
          </span>
        </div>
        {message?.agentLabel === undefined ? null : (
          <div className={css({ minWidth: '0', flex: 1 })}>
            <p className={css({ fontSize: 'xs', paddingBottom: '1' })}>Answered by</p>
            <p className={css({ color: 'text', truncate: true })} title={message.agentLabel}>
              {message.agentLabel}
            </p>
          </div>
        )}
      </div>
      <footer className={bar}>
        <InspectorButton
          data-direction="earlier"
          symbol="earlier"
          label="Earlier"
          disabled={earlier === undefined}
          onClick={() => {
            if (earlier !== undefined) {
              props.onMove(earlier.messageID);
            }
          }}
        />
        <InspectorButton
          data-direction="later"
          symbol="later"
          label="Later"
          disabled={later === undefined}
          onClick={() => {
            if (later !== undefined) {
              props.onMove(later.messageID);
            }
          }}
        />
        <span
          className={css({ textStyle: 'note', color: 'textMuted', marginRight: 'auto' })}
          aria-live="polite"
        >
          {position + 1} of {props.replies.length}
        </span>
        {raw ? null : (
          <TextAction
            size="note"
            onClick={() => {
              if (allOpen) {
                setSelection({ kind: 'reply', messageID: entry.messageID });
                setOpened(new Set());
              } else {
                setOpened(new Set(groups));
              }
            }}
          >
            {allOpen ? 'Close all' : 'Open all'}
          </TextAction>
        )}
      </footer>
    </>
  );
}
