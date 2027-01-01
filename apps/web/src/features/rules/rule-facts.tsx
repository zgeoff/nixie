import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import type { ListedRule } from './types.ts';

export interface RuleFactsProps {
  readonly rule: ListedRule;
  readonly nowMs: number;
}

const warning = css({
  textStyle: 'noteStrong',
  paddingInlineStart: '12px',
  borderInlineStartWidth: '4px',
  borderColor: 'bright.pink',
});

// What is wrong with a rule, and when it ends. An ask or a deny that reached its end no longer holds
// nixie back, so it says so.
export function RuleFacts(props: RuleFactsProps): ReactNode {
  const rule = props.rule;
  const endsAtMs = rule.body?.expiresAtMs;
  const hasEnded = endsAtMs !== undefined && endsAtMs <= props.nowMs;
  const isLoose = hasEnded && rule.state === 'active' && rule.body?.ruling !== 'allow';

  return (
    <>
      {rule.issues.length === 0 ? null : (
        <p role="alert" className={warning}>
          {rule.issues.join(' ')}
        </p>
      )}
      {isLoose ? (
        <p role="alert" className={warning}>
          This rule reached its end, so nixie may do more than it allowed.
        </p>
      ) : null}
      {endsAtMs === undefined ? null : (
        <span className={pageStyles.muted}>
          {hasEnded ? 'Ended ' : 'Ends '}
          <ShownTime atMs={endsAtMs} />
        </span>
      )}
    </>
  );
}
