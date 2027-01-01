import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ToolItem } from '../turns/tool-item.tsx';
import type { Message, ThreadID } from '../types.ts';
import { RequestInputPane } from './request-input-pane.tsx';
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
  borderColor: 'border.card',
  borderWidth: 'block',
  boxShadow: 'inset 0 0 0 0.25px {colors.border.card}',
  overflow: 'hidden',
  color: 'text',
  flexDirection: 'column',
  inset: { base: 'auto 0 0', md: '0 1rem 0 auto' },
  margin: { base: '0 auto', md: 'auto 0' },
  maxHeight: { base: '72dvh', md: 'calc(100dvh - 2rem)' },
  maxWidth: '100vw',
  overflowWrap: 'anywhere',
  width: { base: 'full', md: '25rem', xl: 'calc(var(--agent-panel-width, 26rem) - 1rem)' },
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
  paddingBlock: '4',
  paddingInline: '5',
});

const body = css({
  minHeight: '0',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  paddingInline: '5',
  textStyle: 'listWords',
  _phone: { textStyle: 'listWordsPhone' },
});

export function ReplyInspector(props: ReplyInspectorProps): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);
  const name = `How ${props.reply.name} answered`;
  const position = props.replies.indexOf(props.reply);
  const earlier = props.replies[position - 1];
  const later = props.replies[position + 1];

  useEffect(() => {
    const element = ref.current;

    if (element !== null && !element.open) {
      element.showModal();
    }

    return () => element?.close();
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
        <h2 className={css({ textStyle: 'openedTitle' })}>{name}</h2>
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
              props.onMove(earlier.messageID);
            }
          }}
        />
        <span className={pageStyles.muted}>
          {position + 1} of {props.replies.length}
        </span>
        <Pressable
          kind="plain"
          size="small"
          label="Later"
          disabled={later === undefined}
          onClick={() => {
            if (later !== undefined) {
              props.onMove(later.messageID);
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
  '& summary': { fontFamily: 'name', fontWeight: 'semibold' },
  '& pre': { backgroundColor: 'canvas', borderRadius: 'xl', fontSize: 'sm', padding: '3' },
  '& select': { maxWidth: 'full' },
});

function ReplyBody(props: ReplyInspectorProps): ReactNode {
  const entry = props.reply;
  const messageID = entry.messageID;
  const shown = entry.shown;
  const [selection, setSelection] = useState<InspectionSelection | null>(null);

  return (
    <>
      {entry.turn.context === null ? null : (
        <p className={pageStyles.muted}>
          {entry.turn.context.tokens.toLocaleString()} of{' '}
          {entry.turn.context.window.toLocaleString()} context tokens
        </p>
      )}
      {shown.map((part) => (
        <details key={part.view.namespace} className={section}>
          <summary>{part.view.formatCount(part.items.length)}</summary>
          <part.view.View
            items={part.items}
            threadID={entry.inboxID}
            untilMs={entry.turn.endedAtMs}
          />
        </details>
      ))}
      {entry.tools.length === 0 ? null : (
        <section className={section}>
          <h3 className={pageStyles.subheading}>Tools</h3>
          <ol
            className={css({ display: 'flex', flexDirection: 'column', gap: '3', marginTop: '2' })}
            aria-label="Tools"
          >
            {entry.tools.map((tool, index) => (
              <ToolItem key={index} tool={tool} />
            ))}
          </ol>
        </section>
      )}
      <section className={section}>
        {selection === null ? (
          <Pressable
            kind="sky"
            size="medium"
            label="Inspect model input"
            onClick={() => {
              setSelection({ kind: 'reply', messageID });
            }}
          />
        ) : (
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
        )}
      </section>
    </>
  );
}
