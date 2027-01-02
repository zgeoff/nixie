import { Pressable, ReplySummary } from '@heynixie/design-system';
import type { ComponentProps, ReactNode } from 'react';
import { use, useEffect, useRef } from 'react';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { formatToolsLine } from '../turns/format-tools-line.ts';
import { pickToolTone } from '../turns/pick-tool-tone.ts';
import { InspectionContext } from './inspection-context.ts';

const TOOL_ITEMS = {
  plain: 'action',
  sky: 'running',
  pink: 'waiting',
  yellow: 'failed',
} as const;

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
        items={[
          ...shown.map(() => 'context' as const),
          ...reply.tools.map((tool) => TOOL_ITEMS[pickToolTone(tool)]),
        ]}
        words={label === '' ? 'How this reply was made' : label}
      />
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

interface ReplyButtonProps extends Pick<ComponentProps<typeof ReplySummary>, 'items' | 'words'> {
  readonly label: string;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}

const peekDelayMs = 400;

function ReplyButton(props: ReplyButtonProps): ReactNode {
  const nixie = useNixieClient();
  const didPeek = useRef(false);
  const stop = useRef<() => void>(undefined);

  useEffect(() => () => stop.current?.(), []);

  return (
    <ReplySummary
      aria-expanded={props.isOpen}
      aria-haspopup="dialog"
      aria-label={props.label}
      items={props.items}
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
      words={props.words}
    />
  );
}
