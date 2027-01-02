import { Note, Notice } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import type { ListedRule } from './types.ts';

export interface RuleFactsProps {
  readonly rule: ListedRule;
  readonly nowMs: number;
}

// What is wrong with a rule, and when it ends. An ask or a deny that reached its end no longer holds
// nixie back, so it says so.
export function RuleFacts(props: RuleFactsProps): ReactNode {
  const rule = props.rule;
  const endsAtMs = rule.body?.expiresAtMs;
  const hasEnded = endsAtMs !== undefined && endsAtMs <= props.nowMs;
  const isLoose = hasEnded && rule.state === 'active' && rule.body?.ruling !== 'allow';

  return (
    <>
      {rule.body?.note !== undefined && rule.body.note !== rule.words?.condition?.note ? (
        <p>{rule.body.note}</p>
      ) : null}
      {rule.issues.length === 0 ? null : (
        <div role="alert">
          <Notice tone="pink">{rule.issues.join(' ')}</Notice>
        </div>
      )}
      {isLoose ? (
        <div role="alert">
          <Notice tone="pink">
            This rule reached its end, so nixie may do more than it allowed.
          </Notice>
        </div>
      ) : null}
      {endsAtMs === undefined ? null : (
        <Note>
          {hasEnded ? 'Ended ' : 'Ends '}
          <ShownTime atMs={endsAtMs} />
        </Note>
      )}
    </>
  );
}
