import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { formatRuling } from './format-ruling.ts';
import type { ListedRule } from './types.ts';

const decision = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '7px',
  textStyle: 'noteStrong',
  backgroundColor: 'bg.slip',
  borderRadius: '10px',
  paddingInline: '12px',
  paddingBlock: '5px',
  '&[data-ruling]': { color: 'text.onBright' },
  '&[data-ruling=allow]': { backgroundColor: 'bright.sky' },
  '&[data-ruling=ask]': { backgroundColor: 'bright.pink' },
  '&[data-ruling=deny]': { backgroundColor: 'bright.blank' },
});

interface RuleDecisionProps {
  readonly rule: ListedRule;
  readonly nowMs: number;
}

export function RuleDecision(props: RuleDecisionProps): ReactNode {
  const rule = props.rule;
  const end = rule.body?.expiresAtMs;
  const isCurrent = rule.state === 'active' && (end === undefined || end > props.nowMs);

  return (
    <span className={decision} data-ruling={isCurrent ? rule.body?.ruling : undefined}>
      {rule.state === 'retired' ? 'Retired · ' : ''}
      {rule.body === null ? 'Unreadable' : formatRuling(rule.body.ruling)}
    </span>
  );
}
