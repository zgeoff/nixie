import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { css } from '../../../styled-system/css';
import { Disclosure } from '../../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ShownTime } from '../../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../../system/text/format-outside-text.ts';
import { toMessageAnchor } from '../to-message-anchor.ts';
import { ToolItem } from '../turns/tool-item.tsx';
import type { Message, ThreadID } from '../types.ts';
import { RequestInputPane } from './request-input-pane.tsx';
import { TurnRecord } from './turn-record.tsx';
import type { InspectionSelection, ReadInspectedInput, ReplyDetails } from './types.ts';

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
  '&::backdrop': { backgroundColor: 'rgb(0 0 0 / 0.25)' },
});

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

export function ReplyInspector(props: ReplyInspectorProps): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);
  const name = `How ${props.reply.name} answered`;
  const position = props.replies.indexOf(props.reply);
  const earlier = props.replies[position - 1];
  const later = props.replies[position + 1];
  const turn = props.reply.turn;

  const move = (messageID: string): void => {
    const target = ref.current?.parentElement?.querySelector(
      `#${CSS.escape(toMessageAnchor(messageID))}`,
    );

    target?.scrollIntoView({ block: 'nearest' });
    props.onMove(messageID);
  };

  const elapsed =
    turn.endedAtMs === null ? null : Math.max(0, turn.endedAtMs - turn.startedAtMs) / 1000;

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
      <header className={bar}>
        <div className={css({ minWidth: '0' })}>
          <h2 title={name} className={css({ textStyle: 'openedTitle', lineClamp: '2' })}>
            {name}
          </h2>
          <p className={css({ textStyle: 'note', color: 'textMuted', marginTop: '1' })}>
            <ShownTime atMs={turn.startedAtMs} />
            {elapsed === null ? null : ` · ${elapsed.toFixed(1)}s`}
          </p>
        </div>
        <Pressable
          kind="plain"
          size="small"
          shape="round"
          icon="close"
          aria-label="Close reply details"
          onClick={props.onClose}
        />
      </header>
      <div className={body} key={props.reply.messageID}>
        <ReplyBody {...props} />
      </div>
      <footer className={bar}>
        <Pressable
          kind="plain"
          size="small"
          label="Earlier"
          disabled={earlier === undefined}
          onClick={() => {
            if (earlier !== undefined) {
              move(earlier.messageID);
            }
          }}
        />
        <span className={pageStyles.muted} aria-live="polite">
          {position + 1} of {props.replies.length}
        </span>
        <Pressable
          kind="plain"
          size="small"
          label="Later"
          disabled={later === undefined}
          onClick={() => {
            if (later !== undefined) {
              move(later.messageID);
            }
          }}
        />
      </footer>
    </dialog>
  );
}

const section = css({
  borderTopWidth: '1px',
  borderColor: 'border.hairline',
  paddingBlock: '3',
  '& pre': { overflowWrap: 'anywhere' },
  '& select': { maxWidth: 'full' },
});

function ReplyBody(props: ReplyInspectorProps): ReactNode {
  const entry = props.reply;
  const messageID = entry.messageID;
  const shown = entry.shown;
  const message = props.messages?.find((item) => item.messageID === messageID);
  const [selection, setSelection] = useState<InspectionSelection | null>(null);

  return (
    <>
      {message?.state === 'present' && message.text !== '' ? (
        <blockquote
          className={css({
            borderInlineStartWidth: '4px',
            borderColor: 'bright.sky',
            fontSize: 'sm',
            marginBlockEnd: '3',
            paddingInlineStart: '3',
          })}
        >
          <p className={css({ lineClamp: '3', whiteSpace: 'pre-line' })}>
            {formatOutsideText(message.text)}
          </p>
        </blockquote>
      ) : null}
      {entry.turn.context === null && message?.agentLabel === undefined ? null : (
        <div
          className={css({
            textStyle: 'note',
            color: 'textMuted',
            marginBlockEnd: '3',
            display: 'grid',
            gap: '1',
          })}
        >
          {message?.agentLabel === undefined ? null : <p>{message.agentLabel}</p>}
          {entry.turn.context === null ? null : (
            <p>
              {entry.turn.context.tokens.toLocaleString()} of{' '}
              {entry.turn.context.window.toLocaleString()} context tokens
            </p>
          )}
        </div>
      )}
      {shown.map((part) => (
        <Disclosure
          key={part.view.namespace}
          className={section}
          label={part.view.formatCount(part.items.length)}
        >
          <part.view.View
            items={part.items}
            threadID={entry.inboxID}
            untilMs={entry.turn.endedAtMs}
          />
        </Disclosure>
      ))}
      {entry.tools.length === 0 ? null : (
        <section className={section}>
          <h3 className={css({ textStyle: 'menuPlace' })}>
            {entry.tools.length === 1 ? '1 tool call' : `${entry.tools.length} tool calls`}
          </h3>
          <ol
            className={css({
              marginTop: '1',
              '& > li + li': { borderTopWidth: '1px', borderColor: 'border.hairline' },
            })}
            aria-label="Tools"
          >
            {entry.tools.map((tool, index) => (
              <ToolItem key={`${index}-${tool.actionID ?? ''}`} tool={tool} order={index + 1} />
            ))}
          </ol>
        </section>
      )}
      <section className={section}>
        <div className={css({ display: 'flex', gap: '2', alignItems: 'center', flexWrap: 'wrap' })}>
          <Pressable
            kind="sky"
            size="small"
            aria-expanded={selection !== null}
            label={selection === null ? 'Inspect model input' : 'Hide model input'}
            onClick={() => {
              const next: InspectionSelection | null =
                selection === null ? { kind: 'reply', messageID } : null;

              setSelection(next);
            }}
          />
          <TurnRecord turn={entry.turn} />
        </div>
        {selection === null ? null : (
          <div className={css({ paddingTop: '3' })}>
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
          </div>
        )}
      </section>
    </>
  );
}
