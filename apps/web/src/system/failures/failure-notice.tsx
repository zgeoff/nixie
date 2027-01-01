import { useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useEachMinute } from '../utils/use-each-minute.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { shouldShowFailureNotice } from './should-show-failure-notice.ts';

const notice = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'xl',
  marginBlock: '1',
  display: 'flex',
  gap: '2',
  alignItems: 'center',
  justifyContent: 'space-between',
  '& a': { flexShrink: '0' },
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'calc(100% - 1rem)',
});

// Says on other pages that something in the background has failed for a while, and opens the list.
export function FailureNotice(): ReactNode {
  const onFailuresPage = useRouterState({
    select: (state) => state.location.pathname === '/failures',
  });

  const nixie = useNixieClient();
  const status = useQuery(buildOperationQuery(nixie, 'kernel.status', {}));
  const [nowMs, setNowMs] = useState(() => nixie.now());

  // A failure grows old with no event, so the page looks at the list it holds again each minute.
  useEachMinute(() => {
    setNowMs(nixie.now());
  });

  if (onFailuresPage || !shouldShowFailureNotice(status.data?.failing ?? [], nowMs)) {
    return null;
  }

  return (
    <p className={notice} role="status">
      <span>Some background work needs attention.</span>
      <Link className={pageStyles.sectionLink} to="/failures">
        See what fails
      </Link>
    </p>
  );
}
