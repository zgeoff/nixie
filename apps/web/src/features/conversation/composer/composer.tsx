import type { ClipboardEvent, DragEvent, KeyboardEvent, ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css } from '../../../styled-system/css';
import { useConversationCatchingUp } from '../use-conversation-catching-up.ts';
import { AttachedFiles } from './attached-files.tsx';
import { buildSpanState } from './build-span-state.ts';
import { EMPTY_DRAFT, PICTURE_LIMITS, RECORDING_LIMITS } from './constants.ts';
import { FilePickers } from './file-pickers.tsx';
import { readAttachedFiles } from './read-attached-files.ts';
import { readPicture } from './read-picture.ts';
import { readRecording } from './read-recording.ts';
import { toComposedMessage } from './to-composed-message.ts';
import type { AttachedFile, ComposedMessage, Draft } from './types.ts';
import { usePendingInput } from './use-pending-input.ts';
import { VoiceTypingControl } from './voice-typing-control.tsx';

export interface ComposerProps {
  readonly draft: Draft;
  readonly onDraftChange: (change: (draft: Draft) => Draft) => void;
  readonly onSend: (message: ComposedMessage) => void;

  // whether anything can listen to a recording, which offers a picker for one
  readonly canListen: boolean;

  // set while a turn runs, which you may interrupt
  readonly onInterrupt?: (() => void) | undefined;

  // opens a picture as this browser can, when left out
  readonly readPicture?: (file: File) => Promise<File>;

  // decodes a recording as this browser can, when left out
  readonly readRecording?: (file: File) => Promise<File>;
}

const composer = css({ display: 'flex', flexDirection: 'column', gap: '2' });
const inputRow = css({ alignItems: 'flex-end', display: 'flex', gap: '2' });

const belowRow = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  justifyContent: 'space-between',
});

const muted = css({ color: 'textMuted', fontSize: 'sm' });

const messageBox = css({
  backgroundColor: 'surface',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  flex: '1',
  minWidth: '0',
  padding: '2',
  resize: 'vertical',
});

const button = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  paddingBlock: '2',
  paddingInline: '4',
  _disabled: { cursor: 'default', opacity: 0.5 },
});

export function Composer(props: ComposerProps): ReactNode {
  const isCatchingUp = useConversationCatchingUp();
  const textBox = useRef<HTMLTextAreaElement>(null);
  const pendingInput = usePendingInput(textBox);
  const [notices, setNotices] = useState<readonly string[]>([]);
  const [opening, setOpening] = useState(0);
  const isOpening = opening > 0;

  const attach = async (picked: readonly File[]): Promise<void> => {
    if (picked.length === 0) {
      return;
    }

    setOpening((count) => count + 1);

    const read = await readAttachedFiles({
      picked,
      attached: props.draft.files,
      canListen: props.canListen,
      readPicture: props.readPicture ?? readPicture,
      readRecording: props.readRecording ?? readRecording,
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
      onDragOver={handleDragOver}
      onDrop={(event) => {
        startAttach(readDroppedFiles(event));
      }}
      onSubmit={(event) => {
        event.preventDefault();

        // Enter submits even while the button is off, so this waits for a picture that still opens.
        const message = isOpening ? null : toComposedMessage(props.draft);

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
      {notices.map((notice) => (
        <p className={muted} key={notice} role="status">
          {notice}
        </p>
      ))}
      <div className={inputRow}>
        <textarea
          aria-label="Message"
          className={messageBox}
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
          rows={3}
          value={props.draft.text}
        />
        {props.onInterrupt === undefined ? null : (
          <button
            className={button}
            disabled={isCatchingUp}
            onClick={props.onInterrupt}
            type="button"
          >
            Interrupt
          </button>
        )}
        <button className={button} disabled={isOpening} type="submit">
          Send
        </button>
      </div>
      <div className={belowRow}>
        <FilePickers canListen={props.canListen} onPick={startAttach} />
        <VoiceTypingControl />
      </div>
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
