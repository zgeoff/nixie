import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { PressError } from '../../system/act/press-error.tsx';
import { pickWriteRefusal } from './pick-write-refusal.ts';

export interface WriteProblemProps {
  readonly error: unknown;
}

// Why nixie did not save a skill: every problem that its checks found, or the call's own failure. A
// version that is no longer in force is for the form to show, because the form offers the way on.
export function WriteProblem(props: WriteProblemProps): ReactNode {
  return match(pickWriteRefusal(props.error))
    .with({ kind: 'stale' }, () => null)
    .with({ kind: 'failed' }, () => (
      <PressError error={props.error}>The skill did not save.</PressError>
    ))
    .with({ kind: 'problems' }, (refusal) => (
      <div role="alert">
        <p>Nothing was saved. Fix {refusal.problems.length === 1 ? 'this' : 'these'} first:</p>
        <ul>
          {refusal.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      </div>
    ))
    .exhaustive();
}
