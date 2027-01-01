import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css, cx } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import type { Message, ThreadID } from '../types.ts';
import { InspectionContext } from './inspection-context.ts';
import { ReplyInspector } from './reply-inspector.tsx';
import { RequestInputPane } from './request-input-pane.tsx';
import type {
  InspectableTurn,
  InspectionSelection,
  ReadInspectedInput,
  ReplyDetails,
} from './types.ts';

interface RequestInspectionProps {
  readonly threadID: ThreadID;
  readonly latestReplyID: string | null;
  readonly messages?: readonly Message[];
  readonly turns: readonly InspectableTurn[];
  readonly read: ReadInspectedInput;
  readonly children: ReactNode;
  readonly revision?: string | number;
  readonly replies?: ReadonlyMap<string, ReplyDetails>;
  readonly showsRecords?: boolean;
}

export function RequestInspection(props: RequestInspectionProps): ReactNode {
  return <ThreadInspection key={props.threadID} {...props} />;
}

const split = css({
  '--reply-panel-width': 'min(25vw, 26rem)',
  display: 'flex',
  flexDirection: { base: 'column', lg: 'row' },
  inset: '0',
  position: 'absolute',
});

const conversation = css({ flex: '1', minHeight: '0', minWidth: '0', position: 'relative' });
const besideReply = css({ marginInlineEnd: { xl: 'var(--reply-panel-width)' } });

const pane = css({
  borderColor: 'border',
  borderInlineStartWidth: { base: '0', lg: '1px' },
  borderBlockStartWidth: { base: '1px', lg: '0' },
  display: 'flex',
  flex: '1',
  flexDirection: 'column',
  gap: '4',
  backgroundColor: 'bg.card',
  overflowWrap: 'anywhere',
  overscrollBehavior: 'contain',
  minHeight: '0',
  minWidth: '0',
  overflow: 'auto',
  paddingInline: '4',
  paddingBottom: '4',
  scrollbarWidth: 'thin',
});

function ThreadInspection(props: RequestInspectionProps): ReactNode {
  const opener = useRef<HTMLElement | null>(null);
  const [isOn, setOn] = useState(false);
  const [selection, setSelection] = useState<InspectionSelection | null>(null);
  const [selectionCount, setSelectionCount] = useState(0);
  const replies = props.replies ?? new Map<string, ReplyDetails>();
  const selectedReply = selection?.kind === 'reply' ? replies.get(selection.messageID) : undefined;

  const foldedTurns = new Set<string>();

  if (!isOn && props.showsRecords !== true) {
    for (const reply of replies.values()) {
      foldedTurns.add(reply.turn.turnID);
    }
  }

  const selectedTurn =
    selection?.kind === 'request'
      ? props.turns.find((turn) => turn.turnID === selection.turnID)
      : undefined;

  if (isOn && selection === null && props.latestReplyID !== null) {
    setSelection({ kind: 'reply', messageID: props.latestReplyID });
  }

  const select = (next: InspectionSelection): void => {
    setSelection(next);
    setSelectionCount((count) => count + 1);
  };

  const close = (): void => {
    setSelection(null);
    setOn(false);
    opener.current?.focus({ preventScroll: true });
  };

  return (
    <InspectionContext
      value={{
        isOn,
        replies,
        foldedTurns,
        toggle: (button) => {
          opener.current = button;

          if (isOn) {
            close();
          } else {
            setSelection(null);
            setOn(true);
          }
        },
        selectedMessageID: selection?.kind === 'reply' ? selection.messageID : null,
        closeReply: () => {
          setSelection(null);
        },
        selectReply: (messageID) => {
          select({ kind: 'reply', messageID });
        },
      }}
    >
      <div className={split}>
        <div className={cx(conversation, !isOn && selectedReply !== undefined && besideReply)}>
          {props.children}
        </div>
        {!isOn && selectedReply !== undefined ? (
          <ReplyInspector
            reply={selectedReply}
            replies={[...replies.values()]}
            threadID={props.threadID}
            messages={props.messages}
            read={props.read}
            revision={props.revision}
            onClose={() => {
              setSelection(null);
            }}
            onMove={(messageID) => {
              select({ kind: 'reply', messageID });
            }}
          />
        ) : null}
        {isOn ? (
          <aside
            aria-label="What the model was sent"
            className={pane}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !event.defaultPrevented) {
                event.stopPropagation();

                close();
              }
            }}
          >
            <header
              className={css({
                alignItems: 'center',
                display: 'flex',
                justifyContent: 'space-between',
                gap: '3',
                position: 'sticky',
                top: '0',
                zIndex: '1',
                paddingBlock: '3',
                backgroundColor: 'bg.card',
                borderBottomWidth: '1px',
                borderColor: 'border',
              })}
            >
              <h2 className={css({ textStyle: 'cardName' })}>What the model was sent</h2>
              <Pressable
                aria-label="Close model input"
                icon="close"
                type="button"
                kind="plain"
                shape="round"
                size="small"
                onClick={close}
              />
            </header>
            {props.turns.length === 0 ? null : (
              <label
                className={css({ display: 'grid', gap: '1', fontSize: 'sm', color: 'textMuted' })}
              >
                Turn without a final reply
                <select
                  className={pageStyles.select}
                  value={selectedTurn?.turnID ?? ''}
                  onChange={(event) => {
                    const turn = props.turns.find((choice) => choice.turnID === event.target.value);

                    if (turn !== undefined) {
                      select({ kind: 'request', turnID: turn.turnID, requestID: turn.requestID });
                    }
                  }}
                >
                  <option value="" disabled>
                    Choose a turn
                  </option>
                  {props.turns.map((turn) => (
                    <option key={turn.turnID} value={turn.turnID}>
                      {turn.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {selection === null ? (
              <p>Choose a reply or a turn.</p>
            ) : (
              <RequestInputPane
                key={JSON.stringify([props.revision, selectionCount])}
                selection={selection}
                read={props.read}
                threadID={props.threadID}
                messages={props.messages}
                turnOutcome={selectedTurn?.outcome}
                onPick={(turnID, requestID) => {
                  select({ kind: 'request', turnID, requestID });
                }}
              />
            )}
          </aside>
        ) : null}
      </div>
    </InspectionContext>
  );
}
