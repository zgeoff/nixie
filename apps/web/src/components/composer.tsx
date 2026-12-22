import type { SpanState } from '@heynixie/contract';
import { buildSpanState } from '@heynixie/contract';
import { ignoreRejection } from '@zgeoff/std';
import type { ClipboardEvent, DragEvent, KeyboardEvent, ReactNode } from 'react';
import { useRef, useState } from 'react';
import { useAttachedAudio } from '../audio/use-attached-audio';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { normalizeImage as normalizeInBrowser } from '../image/normalize-image';
import { useAttachedImages } from '../image/use-attached-images';
import { css } from '../styled-system/css';
import { usePendingInput } from '../task/use-pending-input';
import { AttachedAudio } from './attached-audio';
import { AttachedImages } from './attached-images';
import { AudioPicker } from './audio-picker';
import { buildTrimmedMessage } from './build-trimmed-message';
import { ImagePickers } from './image-pickers';

export interface ComposedMessage extends SpanState {
  // the files the message carries: its images, then its audio file, which the outbox tells apart
  // by type
  readonly images?: readonly File[];
}

export interface ComposerProps {
  readonly onSend: (message: ComposedMessage) => void;

  readonly normalizeImage?: (image: File) => Promise<File>;

  // true when the deployment can listen to audio, which adds the audio picker
  readonly hasAudio?: boolean;
}

const emptyMessage: SpanState = { spans: [], text: '' };
const composer = css({ display: 'flex', flexDirection: 'column', gap: '2' });
const inputRow = css({ alignItems: 'flex-end', display: 'flex', gap: '2' });

const messageBox = css({
  backgroundColor: 'surface',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  flex: '1',
  padding: '2',
  resize: 'vertical',
});

const sendButton = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  paddingBlock: '2',
  paddingInline: '4',
});

// The message box and Send wait for hydration, because text typed into the server render is lost.
export function Composer(props: ComposerProps): ReactNode {
  const isHydrated = useIsHydrated();
  const [message, setMessage] = useState<SpanState>(emptyMessage);
  const textBox = useRef<HTMLTextAreaElement>(null);
  const pendingInput = usePendingInput(textBox);
  const attached = useAttachedImages(props.normalizeImage ?? normalizeInBrowser);
  const attachedAudio = useAttachedAudio();
  const hasAudio = props.hasAudio === true;

  const attachFiles = (files: readonly File[]): void => {
    ignoreRejection(attached.attach(files), 'an image that fails to load shows a notice');

    if (hasAudio) {
      attachedAudio.attach(files);
    }
  };

  return (
    <form
      className={composer}
      onDragOver={handleDragOver}
      onDrop={(event) => {
        attachFiles(readDroppedFiles(event));
      }}
      onSubmit={(event) => {
        event.preventDefault();

        // The browser submits on Enter even while the send button is disabled, so this check repeats
        // the button's wait for an image that still scales.
        if (attached.isPending) {
          return;
        }

        const trimmed = buildTrimmedMessage(message);

        const files = [
          ...attached.images.map((image) => image.file),
          ...attachedAudio.audio.map((item) => item.file),
        ];

        if (trimmed.text === '' && files.length === 0) {
          return;
        }

        props.onSend({ ...trimmed, ...pickFiles(files) });

        setMessage(emptyMessage);

        attached.clear();
        attachedAudio.clear();
      }}
    >
      <AttachedImages images={attached.images} onRemove={attached.remove} />
      <AttachedAudio audio={attachedAudio.audio} onRemove={attachedAudio.remove} />
      {attached.notice === null ? null : <p role="status">{attached.notice}</p>}
      {attachedAudio.notice === null ? null : <p role="status">{attachedAudio.notice}</p>}
      <div className={inputRow}>
        <textarea
          aria-label="Message"
          onChange={(event) => {
            const pending = pendingInput.current;
            const text = event.target.value;

            pendingInput.current = undefined;

            setMessage((current) => buildSpanState(current, pending, text));
          }}
          className={messageBox}
          disabled={!isHydrated}
          onKeyDown={handleKeyDown}
          onPaste={(event) => {
            attachFiles(readPastedFiles(event));
          }}
          ref={textBox}
          rows={3}
          value={message.text}
        />
        <ImagePickers
          onPick={(files) => {
            ignoreRejection(attached.attach(files), 'an image that fails to load shows a notice');
          }}
        />
        {hasAudio ? <AudioPicker onPick={attachedAudio.attach} /> : null}
        <button className={sendButton} disabled={attached.isPending || !isHydrated} type="submit">
          Send
        </button>
      </div>
    </form>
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

function pickFiles(files: readonly File[]): Pick<ComposedMessage, 'images'> {
  return files.length === 0 ? {} : { images: files };
}

function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }
}

function readPastedFiles(event: ClipboardEvent<HTMLTextAreaElement>): readonly File[] {
  const files = [...event.clipboardData.files];

  if (files.length > 0 && !event.clipboardData.types.includes('text/plain')) {
    event.preventDefault();
  }

  return files;
}
