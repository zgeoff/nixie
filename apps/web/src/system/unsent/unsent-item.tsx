import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { use, useEffect, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { useBlobURL } from '../utils/use-blob-url.ts';
import { useEachMinute } from '../utils/use-each-minute.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { formatAge } from './format-age.ts';
import type { UnsentEntry } from './types.ts';
import { UnsentContext } from './unsent-context.ts';

export interface UnsentItemProps {
  readonly entry: UnsentEntry;
  readonly onSend: (clientActionID: string) => void;
  readonly onDiscard: (clientActionID: string) => void;
}

// A message nixie may not have, with where it stands and what you can do about it.
export function UnsentItem(props: UnsentItemProps): ReactNode {
  const entry = props.entry;

  return (
    <li>
      <strong className={css({ display: 'block', fontWeight: 'semibold' })}>You</strong>{' '}
      <span className={css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' })}>
        {entry.message.text}
      </span>{' '}
      {entry.message.files.length === 0 ? null : (
        <>
          <UnsentPictures entry={entry} key={entry.message.filesID} />
          <span>With {entry.message.files.map((file) => file.name).join(', ')}. </span>
        </>
      )}
      <UnsentStatus entry={entry} />
      {entry.isStored ? null : (
        <span role="alert">
          {' '}
          This browser won’t store it, so it is kept only until you close this page.
        </span>
      )}
      <UnsentChoices entry={entry} onDiscard={props.onDiscard} onSend={props.onSend} />
    </li>
  );
}

function UnsentPictures(props: Pick<UnsentItemProps, 'entry'>): ReactNode {
  const sender = use(UnsentContext);
  const message = props.entry.message;
  const [files, setFiles] = useState<readonly File[]>([]);

  useEffect(() => {
    let current = true;

    if (sender !== null && message.files.some((file) => file.mediaType.startsWith('image/'))) {
      const readPictures = async (): Promise<void> => {
        const loaded = await sender.readFiles(message);

        if (current) {
          setFiles(loaded);
        }
      };

      void readPictures();
    }

    return () => {
      current = false;
    };
  }, [message, sender]);

  return (
    <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '1' })}>
      {files.map((file, index) =>
        file.type.startsWith('image/') ? <UnsentPicture file={file} key={index} /> : null,
      )}
    </div>
  );
}

interface UnsentPictureProps {
  readonly file: File;
}

function UnsentPicture(props: UnsentPictureProps): ReactNode {
  const url = useBlobURL(props.file);

  return url === null ? null : (
    <img
      alt={props.file.name}
      className={css({ height: '16', width: '16', objectFit: 'cover' })}
      src={url}
    />
  );
}

const link = css({ color: 'link', textDecoration: 'underline' });

interface UnsentStatusProps {
  readonly entry: UnsentEntry;
}

function UnsentStatus(props: UnsentStatusProps): ReactNode {
  const nixie = useNixieClient();
  const message = props.entry.message;
  const [nowMs, setNowMs] = useState(() => nixie.now());
  const age = formatAge(message.writtenAtMs, nowMs);
  const reason = message.refusal?.reason ?? '';

  useEachMinute(() => {
    setNowMs(nixie.now());
  });

  return match(props.entry.state)
    .with('sending', () => (
      <span role="status">{message.failures > 0 ? 'Retrying…' : 'Sending…'}</span>
    ))
    .with('sent', () => <span role="status">Sent</span>)
    .with('waiting', () =>
      message.retryAtMs === null ? (
        <span role="status">Waiting to send</span>
      ) : (
        <RetryCountdown retryAt={message.retryAtMs} />
      ),
    )
    .with('held', () =>
      props.entry.isFromOtherSession ? (
        <span role="status">
          Not sent from this sign-in, {age}. nixie may have it already, so look for it first.
        </span>
      ) : (
        <span role="status">Not sent, {age}</span>
      ),
    )
    .with('refused', 'files-missing', () => <span role="status">Not sent · {reason}</span>)
    .with('asked', () => (
      <span role="status">
        Not sent · {reason}{' '}
        <Link className={link} to="/approvals">
          Open Approvals
        </Link>
      </span>
    ))
    .with('maybe-sent', () => <span role="status">Maybe sent · {reason}</span>)
    .exhaustive();
}

interface RetryCountdownProps {
  readonly retryAt: number;
}

function RetryCountdown(props: RetryCountdownProps): ReactNode {
  const nixie = useNixieClient();
  const [now, setNow] = useState(() => nixie.now());

  useEffect(() => {
    const ticks = { stop: () => {} };

    const tick = (): void => {
      setNow(nixie.now());

      ticks.stop = nixie.startTimer(tick, 1000);
    };

    ticks.stop = nixie.startTimer(tick, 1000);

    return () => {
      ticks.stop();
    };
  }, [nixie]);

  const seconds = Math.max(Math.ceil((props.retryAt - now) / 1000), 1);

  return <span role="status">No answer yet · next try in {seconds} s</span>;
}

function UnsentChoices(props: UnsentItemProps): ReactNode {
  const clientActionID = props.entry.message.clientActionID;

  const sendLabel = match(props.entry.state)
    .with('waiting', () => 'Retry')
    .with('held', 'refused', () => 'Send')
    .with('sending', 'sent', 'asked', 'maybe-sent', 'files-missing', () => null)
    .exhaustive();

  if (props.entry.state === 'sending' || props.entry.state === 'sent') {
    return null;
  }

  return (
    <>
      {' '}
      {sendLabel === null ? null : (
        <button
          onClick={() => {
            props.onSend(clientActionID);
          }}
          type="button"
        >
          {sendLabel}
        </button>
      )}{' '}
      <button
        onClick={() => {
          props.onDiscard(clientActionID);
        }}
        type="button"
      >
        Discard
      </button>
    </>
  );
}
