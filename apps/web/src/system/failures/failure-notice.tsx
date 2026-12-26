import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useEachMinute } from '../utils/use-each-minute.ts';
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

// Says on every page that something in the background has failed for a while, and opens the list.
export function FailureNotice(): ReactNode {
  const nixie = useNixieClient();
  const status = useQuery(buildOperationQuery(nixie, 'kernel.status', {}));
  const [nowMs, setNowMs] = useState(() => nixie.now());

  // A failure grows old with no event, so the page looks at the list it holds again each minute.
  useEachMinute(() => {
    setNowMs(nixie.now());
  });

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
