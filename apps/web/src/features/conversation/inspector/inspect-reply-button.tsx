import type { ReactNode } from 'react';
import { use, useEffect, useRef } from 'react';
import { css } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { ReplySummary } from '../../../system/design/reply-summary/reply-summary.tsx';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { formatToolsLine } from '../turns/format-tools-line.ts';
import { InspectionContext } from './inspection-context.ts';

interface InspectReplyButtonProps {
  readonly messageID: string;
}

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
        <ReplySummary
          items={[
            ...shown.map(() => 'context' as const),
            ...reply.tools.map((tool) =>
              tool.outcome === 'done' ? ('action' as const) : ('failed' as const),
            ),
          ]}
          words={label === '' ? 'How this reply was made' : label}
        />
      </ReplyButton>
    );
  }

  return inspection?.isOn === true ? (
    <Pressable
      label="Inspect model input"
      size="small"
      kind="plain"
      aria-pressed={inspection.selectedMessageID === messageID}
      onClick={() => {
        inspection.selectReply(messageID);
      }}
    />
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
  color: 'text.muted',
  cursor: 'pointer',
  display: 'inline-flex',
  minHeight: { base: '32px', _touch: '44px' },
  gap: '2',
  alignSelf: 'flex-start',
  _after: {
    content: '""',
    width: '7px',
    height: '7px',
    borderBlockStartWidth: '1.5px',
    borderInlineEndWidth: '1.5px',
    transform: 'rotate(45deg)',
    flexShrink: '0',
  },
  minWidth: '0',
  maxWidth: 'full',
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
