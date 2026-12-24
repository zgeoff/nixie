import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatPassedReason } from './format-passed-reason.ts';
import type { PassedTime } from './types.ts';

export interface PassedListProps {
  readonly passed: readonly (PassedTime & {
    readonly taskID?: string;
    readonly name?: string;
  })[];
}

// The times that came late or were skipped, each with why.
export function PassedList(props: PassedListProps): ReactNode {
  if (props.passed.length === 0) {
    return null;
  }

  return (
    <section aria-label="Late and skipped times">
      <h2 className={pageStyles.subheading}>Late and skipped times</h2>
      <ul className={pageStyles.list}>
        {props.passed.map((time) => (
          <li className={pageStyles.row} key={`${time.taskID ?? ''}/${String(time.dueAtMs)}`}>
            <span>
              {time.taskID === undefined ? null : (
                <>
                  <Link
                    className={pageStyles.link}
                    params={{ taskID: time.taskID }}
                    to="/tasks/$taskID"
                  >
                    {time.name}
                  </Link>
                  {' · '}
                </>
              )}
              Due <ShownTime atMs={time.dueAtMs} /> · {formatPassedReason(time)}
              {time.reason === null && time.cameAtMs !== null ? (
                <>
                  {' '}
                  at <ShownTime atMs={time.cameAtMs} />
                </>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
