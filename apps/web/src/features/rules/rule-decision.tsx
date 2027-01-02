import { Badge } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { formatRuling } from './format-ruling.ts';
import type { ListedRule } from './types.ts';

interface RuleDecisionProps {
  readonly rule: ListedRule;
}

export function RuleDecision(props: RuleDecisionProps): ReactNode {
  const rule = props.rule;

  return (
    <Badge tone={rule.body === null ? 'yellow' : 'plain'}>
      {rule.state === 'retired' ? 'Retired · ' : ''}
      {rule.body === null ? 'Unreadable' : formatRuling(rule.body.ruling)}
    </Badge>
  );
}
