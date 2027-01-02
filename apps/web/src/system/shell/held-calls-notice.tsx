import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { PressLink } from '../links/press-link.ts';
import { isPutOff } from '../questions/is-put-off.ts';
import { usePutOffClock } from '../questions/use-put-off-clock.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { PageNotice } from './page-notice.tsx';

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
    <PageNotice
      action={
        <PressLink arrow kind="plain" label="Answer in Approvals" size="small" to="/approvals" />
      }
      tone="pink"
    >
      <p role="status">
        {count === 1
          ? '1 action waits for your approval.'
          : `${count} actions wait for your approval.`}
      </p>
    </PageNotice>
  );
}
