import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client.ts';

const notice = css({
  borderTopWidth: '1px',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

const link = css({ color: 'link', textDecoration: 'underline' });

// A held call waits for the owner, so the conversation says so wherever the owner is reading.
export function HeldCallsNotice(): ReactNode {
  const nixie = useNixieClient();
  const approvals = useQuery(nixie.queryUtils.approvals.list.queryOptions({ input: {} }));
  const count = approvals.data?.holds.length ?? 0;

  if (count === 0) {
    return null;
  }

  return (
    <p className={notice} role="status">
      {count === 1 ? '1 call waits for your approval.' : `${count} calls wait for your approval.`}{' '}
      <Link className={link} to="/approvals">
        Answer in Approvals
      </Link>
    </p>
  );
}
