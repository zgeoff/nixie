import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { collectGivenLines } from './collect-given-lines.ts';
import type { WholeTask } from './types.ts';

export interface TaskGivenProps {
  readonly task: WholeTask;
}

const summary = css({ cursor: 'pointer' });

// What the task may use, and how it reports.
export function TaskGiven(props: TaskGivenProps): ReactNode {
  return (
    <details className={pageStyles.muted}>
      <summary className={summary}>What it may use</summary>
      <ul>
        {collectGivenLines(props.task).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </details>
  );
}
