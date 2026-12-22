import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildActQuery } from '../act/build-act-query.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { shouldShowFailureNotice } from './should-show-failure-notice.ts';

const notice = css({
  borderBottomWidth: '1px',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

const link = css({ color: 'link', textDecoration: 'underline' });
const TICK_MS = 60_000;

// Says on every page that something in the background has failed for a while, and opens the list.
export function FailureNotice(): ReactNode {
  const nixie = useNixieClient();
  const status = useQuery(buildActQuery(nixie, 'kernel.status', {}));
  const [nowMs, setNowMs] = useState(() => nixie.now());

  // A failure grows old with no event, so the page looks at the list it holds again each minute.
  useEffect(() => {
    const ticks = { stop: () => {} };

    const tick = (): void => {
      setNowMs(nixie.now());

      ticks.stop = nixie.startTimer(tick, TICK_MS);
    };

    ticks.stop = nixie.startTimer(tick, TICK_MS);

    return () => {
      ticks.stop();
    };
  }, [nixie]);

  if (!shouldShowFailureNotice(status.data?.failing ?? [], nowMs)) {
    return null;
  }

  return (
    <p className={notice} role="status">
      Something nixie does in the background keeps failing.{' '}
      <Link className={link} to="/failures">
        See what fails
      </Link>
    </p>
  );
}
