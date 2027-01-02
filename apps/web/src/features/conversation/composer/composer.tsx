import type { ClipboardEvent, DragEvent, KeyboardEvent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../../styled-system/css';
import { MessageBox } from '../../../system/design/message-box/message-box.tsx';
import { subscribeToDismissal } from '../../../system/shell/subscribe-to-dismissal.ts';
import { useConversationCatchingUp } from '../use-conversation-catching-up.ts';
import { AttachedFiles } from './attached-files.tsx';
import { buildSpanState } from './build-span-state.ts';
import { EMPTY_DRAFT, PICTURE_LIMITS, RECORDING_LIMITS } from './constants.ts';
import { FilePickers } from './file-pickers.tsx';
import { describeAttachmentLimits, readAttachedFiles } from './read-attached-files.ts';
import { readPicture } from './read-picture.ts';
import { toComposedMessage } from './to-composed-message.ts';
import type { AttachedFile, ComposedMessage, Draft } from './types.ts';
import { usePendingInput } from './use-pending-input.ts';
import { VoiceTypingControl } from './voice-typing-control.tsx';

export interface ComposerProps {
  readonly draft: Draft;
  readonly onDraftChange: (change: (draft: Draft) => Draft) => void;
  readonly onSend: (message: ComposedMessage) => void;
  readonly isSendDisabled?: boolean | undefined;
  readonly sendLabel?: string;

  // set while a turn runs, which you may interrupt
  readonly onInterrupt?: (() => void) | undefined;

  // opens a picture as this browser can, when left out
  readonly readPicture?: (file: File) => Promise<File>;
}

const composer = css({ display: 'flex', flexDirection: 'column', gap: '2' });

const attachPanel = css({
  backgroundColor: 'bg.card',
  borderColor: 'border.slip',
  borderRadius: '2xl',
  borderWidth: 'thin',
  boxShadow: 'inset 0 0 0 0.75px {colors.border.slip}, 5px 5px {colors.bg.slip}',
  bottom: 'calc(100% + token(spacing.2))',
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  insetInlineStart: '-2',
  maxHeight: '50dvh',
  maxWidth: 'calc(100vw - 3rem)',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'thin',
  padding: '3',
  position: 'absolute',
  width: '18rem',
  zIndex: '4',
});

const muted = css({ color: 'textMuted', fontSize: 'sm' });

export function Composer(props: ComposerProps): ReactNode {
  const isCatchingUp = useConversationCatchingUp();
  const textBox = useRef<HTMLTextAreaElement>(null);
  const attachMenu = useRef<HTMLDetailsElement>(null);
  const pendingInput = usePendingInput(textBox);
  const [notices, setNotices] = useState<readonly string[]>([]);
  const [opening, setOpening] = useState(0);
  const isOpening = opening > 0;
  const limits = describeAttachmentLimits(props.draft.files);
  const isSendDisabled = isOpening || props.isSendDisabled === true || limits.length > 0;

  useEffect(() => {
    const menu = attachMenu.current;

    return subscribeToDismissal(menu, () => {
      if (menu?.open === true) {
        menu.open = false;
      }
    });
  }, []);

  const attach = async (picked: readonly File[]): Promise<void> => {
    if (picked.length === 0) {
      return;
    }

    setOpening((count) => count + 1);

    const read = await readAttachedFiles({
      picked,
      attached: props.draft.files,
      readPicture: props.readPicture ?? readPicture,
    });

    setOpening((count) => count - 1);
    setNotices(read.notices);

    props.onDraftChange((draft) => ({
      ...draft,
      files: buildAttachedFiles(draft.files, read.files),
    }));
  };

  const startAttach = (picked: readonly File[]): void => {
    void attach(picked);
  };

  return (
    <form
      className={composer}
      onKeyDown={(event) => {
        const menu = attachMenu.current;

        if (event.key === 'Escape' && menu?.open === true) {
          event.stopPropagation();

          menu.open = false;
          menu.querySelector('summary')?.focus();
        }
      }}
      onDragOver={handleDragOver}
      onDrop={(event) => {
        startAttach(readDroppedFiles(event));
      }}
      onSubmit={(event) => {
        event.preventDefault();

        // Enter can submit even while the button is disabled.
        const message = isSendDisabled ? null : toComposedMessage(props.draft);

        if (message === null) {
          return;
        }

        props.onSend(message);
        props.onDraftChange(() => EMPTY_DRAFT);

        setNotices([]);
      }}
    >
      <AttachedFiles
        files={props.draft.files}
        onRemove={(id) => {
          setNotices([]);

          props.onDraftChange((draft) => ({
            ...draft,
            files: draft.files.filter((attached) => attached.id !== id),
          }));
        }}
      />
      {isOpening ? (
        <p className={muted} role="status">
          Preparing attachments…
        </p>
      ) : null}
      {[...new Set([...limits, ...notices])].map((notice) => (
        <p className={muted} key={notice} role="status">
          {notice}
        </p>
      ))}
      <MessageBox
        secondaryAction={
          props.onInterrupt === undefined ? null : (
            <button
              type="button"
              aria-label="Interrupt"
              title="Interrupt"
              className={css({
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: '0',
                gap: '2',
                minHeight: '40px',
                paddingInline: '3',
                borderRadius: 'round',
                textStyle: 'pressSmall',
                backgroundColor: 'bg.slip',
                color: 'text',
                _hover: { backgroundColor: 'bright.yellow', color: 'text.onBright' },
                _disabled: { opacity: 0.55 },
                _phone: {
                  width: '44px',
                  minHeight: '44px',
                  paddingInline: '0',
                  marginInlineEnd: '-1',
                },
              })}
              disabled={isCatchingUp}
              onClick={props.onInterrupt}
            >
              <svg
                viewBox="0 0 16 16"
                width="16"
                height="16"
                aria-hidden="true"
                fill="currentColor"
              >
                <rect x="1" y="1" width="14" height="14" rx="4" />
              </svg>
              <span className={css({ _phone: { srOnly: true } })}>Interrupt</span>
            </button>
          )
        }
        menuRef={attachMenu}
        sendLabel={props.sendLabel}
        isSendDisabled={isSendDisabled}
        menu={
          <div className={attachPanel}>
            <FilePickers
              onPick={(picked) => {
                attachMenu.current?.removeAttribute('open');
                startAttach(picked);
              }}
            />
            <div className={css({ borderTopWidth: '1px', borderColor: 'border', paddingTop: '3' })}>
              <VoiceTypingControl />
            </div>
          </div>
        }
        aria-label="Message"
        placeholder="Write a message"
        onChange={(event) => {
          const pending = pendingInput.current;
          const text = event.target.value;

          pendingInput.current = undefined;

          props.onDraftChange((draft) => ({
            files: draft.files,
            ...buildSpanState(draft, pending, text),
          }));
        }}
        onKeyDown={handleKeyDown}
        onPaste={(event) => {
          startAttach(readPastedFiles(event));
        }}
        ref={textBox}
        rows={1}
        value={props.draft.text}
      />
    </form>
  );
}

const fileLimits = { picture: PICTURE_LIMITS.count, recording: RECORDING_LIMITS.count } as const;

// The files with each new one that still has room. Two picks that open at once can fill it together.
function buildAttachedFiles(
  attached: Draft['files'],
  opened: readonly AttachedFile[],
): Draft['files'] {
  return [...attached, ...opened].filter(
    (file, index, files) =>
      index < attached.length ||
      file.kind === 'file' ||
      files.slice(0, index).filter((earlier) => earlier.kind === file.kind).length <
        fileLimits[file.kind],
  );
}

function handleDragOver(event: DragEvent<HTMLFormElement>): void {
  if (event.dataTransfer.types.includes('Files')) {
    event.preventDefault();
  }
}

function readDroppedFiles(event: DragEvent<HTMLFormElement>): readonly File[] {
  const files = [...event.dataTransfer.files];

  if (files.length > 0) {
    event.preventDefault();
  }

  return files;
}

function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }
}

// A copy from a document can carry a picture of its text beside the text, and then the text goes in too.
function readPastedFiles(event: ClipboardEvent<HTMLTextAreaElement>): readonly File[] {
  const files = [...event.clipboardData.files];

  if (files.length > 0 && !event.clipboardData.types.includes('text/plain')) {
    event.preventDefault();
  }

  return files;
}
