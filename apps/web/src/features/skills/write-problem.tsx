import type { ReactNode } from 'react';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { pickWriteRefusal } from './pick-write-refusal.ts';

export interface WriteProblemProps {
  readonly error: unknown;
}

// Why nixie did not save a skill: every problem that its checks found, or the call's own failure. A
// version that is no longer in force is for the form to show, because the form offers the way on.
export function WriteProblem(props: WriteProblemProps): ReactNode {
  const refusal = pickWriteRefusal(props.error);

  if (refusal.kind === 'stale') {
    return null;
  }

  if (refusal.kind === 'failed') {
    return <p role="alert">{describePressError('The skill did not save.', props.error)}</p>;
  }

  return (
    <div role="alert">
      <p>Nothing was saved. Fix {refusal.problems.length === 1 ? 'this' : 'these'} first:</p>
      <ul className={pageStyles.list}>
        {refusal.problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </div>
  );
}
