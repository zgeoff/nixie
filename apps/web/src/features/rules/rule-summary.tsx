import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatRuling } from './format-ruling.ts';
import { RuleFacts } from './rule-facts.tsx';
import { RuleWordsText } from './rule-words-text.tsx';
import type { ListedRule } from './types.ts';
import { useRuleName } from './use-rule-name.ts';

export interface RuleSummaryProps {
  readonly rule: ListedRule;
}

// One rule of a list: its name, what it does, its words and the facts about it.
export function RuleSummary(props: RuleSummaryProps): ReactNode {
  const nixie = useNixieClient();
  const rule = props.rule;
  const name = useRuleName(rule) ?? `Rule ${rule.rule}, which would not open`;

  return (
    <li aria-label={name} className={pageStyles.row}>
      <Link className={pageStyles.link} params={{ rule: rule.rule }} to="/rules/$rule">
        {name}
      </Link>
      {rule.body === null ? null : (
        <span className={pageStyles.muted}>
          {rule.state === 'retired' ? 'Retired · ' : ''}
          {formatRuling(rule.body.ruling)}
        </span>
      )}
      {rule.words === null ? null : <RuleWordsText words={rule.words} />}
      <RuleFacts nowMs={nixie.now()} rule={rule} />
    </li>
  );
}
