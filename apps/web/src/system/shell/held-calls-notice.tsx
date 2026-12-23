import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../act/build-operation-query.ts';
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

// A question waits for the owner, so the page says so wherever the owner is reading.
export function HeldCallsNotice(): ReactNode {
  const nixie = useNixieClient();
  const questions = useQuery(buildOperationQuery(nixie, 'kernel.questions', { state: 'open' }));
  const count = questions.data?.length ?? 0;

  if (count === 0) {
    return null;
  }

  return (
    <p className={notice} role="status">
      {count === 1
        ? '1 action waits for your approval.'
        : `${count} actions wait for your approval.`}{' '}
      <Link className={link} to="/approvals">
        Answer in Approvals
      </Link>
    </p>
  );
}
