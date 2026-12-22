import { ignoreRejection } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { isAudioFile } from '../audio/is-audio-file';
import { formatOutboxAge } from '../outbox/format-outbox-age';
import type { AudioRefusalReason, OutboxEntry } from '../outbox/use-outbox';
import { css } from '../styled-system/css';
import type { OutboxMessage } from '../types';
import { useNixieClient } from '../utils/use-nixie-client';
import { ImageThumbnail } from './image-thumbnail';

export interface OutboxItemProps {
  readonly entry: OutboxEntry;
  readonly onDiscard: (clientMessageID: string) => void;
  readonly onRetry: (message: OutboxMessage) => Promise<void>;
}

export function OutboxItem(props: OutboxItemProps): ReactNode {
  return (
    <li>
      <strong className={css({ display: 'block', fontWeight: 'semibold' })}>You</strong>{' '}
      <span className={css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' })}>
        {props.entry.message.text}
      </span>{' '}
      {renderImages((props.entry.message.images ?? []).filter((file) => !isAudioFile(file)))}
      {renderAudio((props.entry.message.images ?? []).filter((file) => isAudioFile(file)))}
      {renderStatus(props)}
    </li>
  );
}

function renderImages(images: readonly File[]): ReactNode {
  if (images.length === 0) {
    return null;
  }

  return (
    <ul aria-label="Images" className={css({ display: 'flex', flexWrap: 'wrap', gap: '2' })}>
      {images.map((image, index) => (
        <li key={index}>
          <ImageThumbnail alt={`Image ${index + 1}`} image={image} />
        </li>
      ))}
    </ul>
  );
}

function renderAudio(audio: readonly File[]): ReactNode {
  if (audio.length === 0) {
    return null;
  }

  return (
    <ul aria-label="Audio" className={css({ display: 'flex', flexWrap: 'wrap', gap: '2' })}>
      {audio.map((file, index) => (
        <li key={index}>{file.name}</li>
      ))}
    </ul>
  );
}

function renderStatus(props: OutboxItemProps): ReactNode {
  const entry = props.entry;

  if (entry.status === 'sending') {
    return <span role="status">{(entry.failures ?? 0) > 0 ? 'Retrying…' : 'Sending…'}</span>;
  }

  if (entry.status === 'sent') {
    return <span role="status">Sent</span>;
  }

  if (entry.status === 'held') {
    return <HeldStatus {...props} />;
  }

  if (entry.audioRefusal !== undefined) {
    return (
      <>
        <span role="status">Not sent · {describeAudioRefusal(entry.audioRefusal)}</span>{' '}
        <button
          onClick={() => {
            props.onDiscard(entry.message.clientMessageId);
          }}
          type="button"
        >
          Discard
        </button>
      </>
    );
  }

  return (
    <>
      {entry.retryAt === undefined ? (
        <span role="status">Not sent</span>
      ) : (
        <RetryCountdown retryAt={entry.retryAt} />
      )}{' '}
      <button
        onClick={() => {
          ignoreRejection(props.onRetry(entry.message), 'a failed send shows on its outbox entry');
        }}
        type="button"
      >
        Retry
      </button>
    </>
  );
}

function HeldStatus(props: OutboxItemProps): ReactNode {
  const nixie = useNixieClient();
  const message = props.entry.message;

  return (
    <>
      <span role="status">Not sent · {formatOutboxAge(message.writtenAt, nixie.clock.now())}</span>{' '}
      <button
        onClick={() => {
          ignoreRejection(props.onRetry(message), 'a failed send shows on its outbox entry');
        }}
        type="button"
      >
        Send
      </button>{' '}
      <button
        onClick={() => {
          props.onDiscard(message.clientMessageId);
        }}
        type="button"
      >
        Discard
      </button>
    </>
  );
}

function describeAudioRefusal(reason: AudioRefusalReason): string {
  const reasons = {
    too_large: 'an audio file is too large',
    too_long: 'an audio file is too long',
    too_many: 'there are too many audio files',
    unsupported_type: 'nixie does not take the type of an audio file',
  } as const;

  return reasons[reason];
}

interface RetryCountdownProps {
  readonly retryAt: number;
}

function RetryCountdown(props: RetryCountdownProps): ReactNode {
  const clock = useNixieClient().clock;
  const [now, setNow] = useState(() => clock.now());

  useEffect(() => {
    const ticks = { stop: () => {} };

    const tick = (): void => {
      setNow(clock.now());

      ticks.stop = clock.schedule(tick, 1000);
    };

    ticks.stop = clock.schedule(tick, 1000);

    return () => {
      ticks.stop();
    };
  }, [clock]);

  const seconds = Math.max(Math.ceil((props.retryAt - now) / 1000), 1);

  return <span role="status">Not sent · next try in {seconds} s</span>;
}
