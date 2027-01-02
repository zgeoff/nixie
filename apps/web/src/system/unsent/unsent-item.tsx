import { ErrorNote, Inline, Note, Pressable, Stack } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { use, useEffect, useState } from 'react';
import { match } from 'ts-pattern';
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
      <Stack gap="tight">
        <strong className={css({ textStyle: 'noteStrong' })}>You</strong>
        <p className={css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' })}>
          {entry.message.text}
        </p>
        {entry.message.files.length === 0 ? null : (
          <>
            <UnsentPictures entry={entry} key={entry.message.filesID} />
            <Note>With {entry.message.files.map((file) => file.name).join(', ')}.</Note>
          </>
        )}
        <UnsentStatus entry={entry} />
        {entry.isStored ? null : (
          <ErrorNote>
            This browser won’t store it, so it is kept only until you close this page.
          </ErrorNote>
        )}
        <UnsentChoices entry={entry} onDiscard={props.onDiscard} onSend={props.onSend} />
      </Stack>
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
    <Inline gap="tight">
      {files.map((file, index) =>
        file.type.startsWith('image/') ? <UnsentPicture file={file} key={index} /> : null,
      )}
    </Inline>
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
      <Note role="status">{message.failures > 0 ? 'Retrying…' : 'Sending…'}</Note>
    ))
    .with('sent', () => <Note role="status">Sent</Note>)
    .with('waiting', () =>
      message.retryAtMs === null ? (
        <Note role="status">Waiting to send</Note>
      ) : (
        <RetryCountdown retryAt={message.retryAtMs} />
      ),
    )
    .with('held', () =>
      props.entry.isFromOtherSession ? (
        <Note role="status">
          Not sent from this sign-in, {age}. nixie may have it already, so look for it first.
        </Note>
      ) : (
        <Note role="status">Not sent, {age}</Note>
      ),
    )
    .with('refused', 'files-missing', () => <Note role="status">Not sent · {reason}</Note>)
    .with('maybe-sent', () => <Note role="status">Maybe sent · {reason}</Note>)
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

  return <Note role="status">No answer yet · next try in {seconds} s</Note>;
}

function UnsentChoices(props: UnsentItemProps): ReactNode {
  const clientActionID = props.entry.message.clientActionID;

  const sendLabel = match(props.entry.state)
    .with('waiting', () => 'Retry')
    .with('held', 'refused', () => 'Send')
    .with('sending', 'sent', 'maybe-sent', 'files-missing', () => null)
    .exhaustive();

  if (props.entry.state === 'sending' || props.entry.state === 'sent') {
    return null;
  }

  return (
    <Inline>
      {sendLabel === null ? null : (
        <Pressable
          kind="plain"
          label={sendLabel}
          onClick={() => {
            props.onSend(clientActionID);
          }}
          size="small"
        />
      )}
      <Pressable
        kind="plain"
        label="Discard"
        onClick={() => {
          props.onDiscard(clientActionID);
        }}
        size="small"
      />
    </Inline>
  );
}
