import type { InputOf } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatNotice } from './format-notice.ts';
import { RuleOffer } from './rule-offer.tsx';
import type { OfferedRules, TaskNotice } from './types.ts';
import { useTaskRefresh } from './use-task-refresh.ts';

export interface TaskNoticesProps {
  readonly notices: readonly TaskNotice[];
}

// Under a turn, a line for each task that nixie scheduled, changed or stopped in it, with its undo.
export function TaskNotices(props: TaskNoticesProps): ReactNode {
  return props.notices.map((notice) => <NoticeLine key={notice.changeID} notice={notice} />);
}

interface NoticeLineProps {
  readonly notice: TaskNotice;
}

const quiet = css({ color: 'textMuted', fontSize: 'sm' });

function NoticeLine(props: NoticeLineProps): ReactNode {
  const notice = props.notice;
  const press = usePress('tasks.undo', notice);
  const isCatchingUp = useCatchingUp('tasks.notices');
  const refresh = useTaskRefresh();
  const [rules, setRules] = useState<OfferedRules | null>(null);
  const text = formatNotice(notice);

  const undo = useMutation({
    mutationFn: (input: InputOf<'tasks.undo'>) => runForValue(press, input),
    onSuccess: (undone) => {
      setRules(undone.rules);
    },
    onSettled: refresh,
  });

  return (
    <li aria-label={text} className={quiet}>
      <Link className={pageStyles.link} params={{ taskID: notice.taskID }} to="/tasks/$taskID">
        {text}
      </Link>
      {notice.nextAtMs === null ? null : (
        <>
          {' '}
          (next: <ShownTime atMs={notice.nextAtMs} />)
        </>
      )}
      {' · '}
      {notice.undo === 'available' ? (
        <>
          {notice.kind === 'removed' && notice.isOngoing ? (
            <span>An undo starts it again without what it remembered. </span>
          ) : null}
          <button
            className={pageStyles.link}
            disabled={isCatchingUp || undo.isPending}
            onClick={() => {
              undo.mutate({ changeID: notice.changeID });
            }}
            type="button"
          >
            Undo
          </button>
        </>
      ) : (
        <span>{notice.undo === 'undone' ? 'Undone' : 'Changed since'}</span>
      )}
      <PressWait press={press} />
      {undo.isError ? (
        <p role="alert">{describePressError('The undo did not go through.', undo.error)}</p>
      ) : null}
      {rules === null ? null : (
        <RuleOffer rules={rules} shownBy="tasks.notices" taskID={notice.taskID} />
      )}
    </li>
  );
}
