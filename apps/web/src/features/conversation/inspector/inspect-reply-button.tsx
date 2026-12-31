import type { ReactNode } from 'react';
import { use, useEffect, useRef } from 'react';
import { css } from '../../../styled-system/css';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { formatToolsLine } from '../turns/format-tools-line.ts';
import { InspectionContext } from './inspection-context.ts';

interface InspectReplyButtonProps {
  readonly messageID: string;
}

const blocks = css({
  alignItems: 'flex-end',
  borderBottomColor: 'borderStrong',
  borderBottomWidth: '1px',
  display: 'flex',
  flexShrink: '0',
  gap: '2px',
  paddingBottom: '1px',
  '& > span': { borderRadius: '4px', width: '10px' },
});

export function InspectReplyButton(props: InspectReplyButtonProps): ReactNode {
  const messageID = props.messageID;
  const inspection = use(InspectionContext);

  if (inspection !== null && !inspection.isOn) {
    const reply = inspection.replies.get(messageID);

    if (reply === undefined) {
      return null;
    }

    const turn = reply.turn;
    const count = reply.tools.length;
    const shown = reply.shown;

    const label = formatToolsLine([], turn, [
      ...shown.map((part) => part.view.formatCount(part.items.length)),
      ...(count === 0 ? [] : [count === 1 ? '1 tool' : `${count} tools`]),
    ]);

    return (
      <ReplyButton
        isOpen={inspection.selectedMessageID === messageID}
        label={`How ${reply.name} answered · ${label}`}
        onOpen={() => {
          inspection.selectReply(messageID);
        }}
        onClose={inspection.closeReply}
      >
        <span className={blocks} aria-hidden="true">
          {shown.length > 0 ? (
            <span className={css({ backgroundColor: 'yellow', height: '14px' })} />
          ) : null}
          {reply.tools.slice(0, 5).map((tool, index) => (
            <span
              key={index}
              className={css({
                backgroundColor: tool.outcome === 'done' ? 'sky' : 'pink',
                height: '10px',
              })}
            />
          ))}
          <span className={css({ backgroundColor: 'sky', height: '7px' })} />
        </span>
        {label}
      </ReplyButton>
    );
  }

  return inspection?.isOn === true ? (
    <button
      aria-pressed={inspection.selectedMessageID === messageID}
      className={pageStyles.button}
      onClick={() => {
        inspection.selectReply(messageID);
      }}
      type="button"
    >
      Inspect model input
    </button>
  ) : null;
}

interface ReplyButtonProps {
  readonly children: ReactNode;
  readonly label: string;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}

const peekDelayMs = 400;

const button = css({
  alignItems: 'center',
  color: 'textMuted',
  display: 'inline-flex',
  fontSize: 'sm',
  gap: '2',
  marginTop: '1',
  minHeight: '9',
  textAlign: 'start',
  userSelect: 'none',
  _expanded: { color: 'text', textDecoration: 'underline', textUnderlineOffset: '4px' },
  _hover: { color: 'text', textDecoration: 'underline' },
});

function ReplyButton(props: ReplyButtonProps): ReactNode {
  const nixie = useNixieClient();
  const didPeek = useRef(false);
  const stop = useRef<() => void>(undefined);

  useEffect(() => () => stop.current?.(), []);

  return (
    <button
      aria-expanded={props.isOpen}
      aria-haspopup="dialog"
      aria-label={props.label}
      className={button}
      onClick={(event) => {
        if (!didPeek.current || event.detail === 0) {
          props.onOpen();
        }
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) {
          return;
        }

        stop.current?.();
        didPeek.current = false;

        if (event.pointerType === 'touch') {
          return;
        }

        const stopTimer = nixie.startTimer(() => {
          didPeek.current = true;

          props.onOpen();
        }, peekDelayMs);

        // A modal takes the pointer away from the button that opened it.
        const controller = new AbortController();

        stop.current = () => {
          stopTimer();

          controller.abort();
        };

        const release = (): void => {
          stop.current?.();

          if (didPeek.current) {
            props.onClose();
          }
        };

        const options = { capture: true, signal: controller.signal };
        const document = event.currentTarget.ownerDocument;

        document.addEventListener('pointerup', release, options);
        document.addEventListener('pointercancel', release, options);
        document.defaultView?.addEventListener('blur', release, { signal: controller.signal });
      }}
      type="button"
    >
      {props.children}
    </button>
  );
}
