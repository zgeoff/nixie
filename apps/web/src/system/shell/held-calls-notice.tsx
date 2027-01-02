import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { isPutOff } from '../questions/is-put-off.ts';
import { usePutOffClock } from '../questions/use-put-off-clock.ts';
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

const link = css({
  color: 'link',
  textDecoration: 'underline',
  _touch: { display: 'inline-block', paddingBlock: '2.5' },
});

// A question waits for the owner, so the page says so wherever the owner is reading. One put off
// waits again once its time passes.
export function HeldCallsNotice(): ReactNode {
  const nixie = useNixieClient();
  const questions = useQuery(buildOperationQuery(nixie, 'kernel.questions', { state: 'open' }));
  const open = questions.data ?? [];
  const nowMs = usePutOffClock(open);
  const count = open.filter((question) => !isPutOff(question, nowMs)).length;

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
