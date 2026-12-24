import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import type { ListedRule } from './types.ts';

export interface RuleFactsProps {
  readonly rule: ListedRule;
  readonly nowMs: number;
}

// What is wrong with a rule, when it ends, and when it last decided an action. An ask or a deny that
// reached its end no longer holds nixie back, so it says so.
export function RuleFacts(props: RuleFactsProps): ReactNode {
  const rule = props.rule;
  const endsAtMs = rule.body?.expiresAtMs;
  const hasEnded = endsAtMs !== undefined && endsAtMs <= props.nowMs;
  const isLoose = hasEnded && rule.state === 'active' && rule.body?.ruling !== 'allow';

  return (
    <>
      {rule.issues.length === 0 ? null : <p role="alert">{rule.issues.join(' ')}</p>}
      {isLoose ? (
        <p role="alert">This rule reached its end, so nixie may do more than it allowed.</p>
      ) : null}
      <span className={pageStyles.muted}>
        {endsAtMs === undefined ? null : (
          <>
            {hasEnded ? 'Ended ' : 'Ends '}
            <ShownTime atMs={endsAtMs} />
            {' · '}
          </>
        )}
        {rule.lastDecidedAtMs === null ? (
          'Has not decided an action yet'
        ) : (
          <>
            Last decided an action <ShownTime atMs={rule.lastDecidedAtMs} />
          </>
        )}
      </span>
    </>
  );
}
