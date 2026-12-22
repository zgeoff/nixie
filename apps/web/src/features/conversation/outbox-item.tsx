import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../styled-system/css';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { OutboxEntry } from './types.ts';

export interface OutboxItemProps {
  readonly entry: OutboxEntry;
  readonly onRetry: (clientMessageID: string) => void;
  readonly onDiscard: (clientMessageID: string) => void;
}

export function OutboxItem(props: OutboxItemProps): ReactNode {
  const isCatchingUp = useCatchingUp();

  return (
    <li>
      <strong className={css({ display: 'block', fontWeight: 'semibold' })}>You</strong>{' '}
      <span className={css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' })}>
        {props.entry.text}
      </span>{' '}
      {renderStatus(props, isCatchingUp)}
    </li>
  );
}

const link = css({ color: 'link', textDecoration: 'underline' });

function renderStatus(props: OutboxItemProps, isCatchingUp: boolean): ReactNode {
  const entry = props.entry;

  if (entry.status === 'waiting' || entry.status === 'sending') {
    return <span role="status">{entry.failures > 0 ? 'Retrying…' : 'Sending…'}</span>;
  }

  if (entry.status === 'sent') {
    return <span role="status">Sent</span>;
  }

  if (entry.status === 'unknown') {
    return (
      <>
        <span role="status">Maybe sent · {entry.reason}</span>{' '}
        <button
          onClick={() => {
            props.onDiscard(entry.clientMessageID);
          }}
          type="button"
        >
          Discard
        </button>
      </>
    );
  }

  if (entry.status === 'refused') {
    return (
      <>
        <span role="status">Not sent · {entry.reason}</span>{' '}
        {entry.isHeld === true ? (
          <Link className={link} to="/approvals">
            Open Approvals
          </Link>
        ) : null}{' '}
        <button
          onClick={() => {
            props.onDiscard(entry.clientMessageID);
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
        disabled={isCatchingUp}
        onClick={() => {
          props.onRetry(entry.clientMessageID);
        }}
        type="button"
      >
        Retry
      </button>{' '}
      <button
        onClick={() => {
          props.onDiscard(entry.clientMessageID);
        }}
        type="button"
      >
        Discard
      </button>
    </>
  );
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

  return <span role="status">Not sent · next try in {seconds} s</span>;
}
