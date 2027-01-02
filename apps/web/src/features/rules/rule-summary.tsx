import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { RuleDecision } from './rule-decision.tsx';
import { RuleFacts } from './rule-facts.tsx';
import { RuleWordsText } from './rule-words-text.tsx';
import type { ListedRule } from './types.ts';

export interface RuleSummaryProps {
  readonly rule: ListedRule;
  readonly isSearching?: boolean;
  readonly name: string | null;
}

// One rule of a list: its name, what it does, its words and the facts about it.
export function RuleSummary(props: RuleSummaryProps): ReactNode {
  const nixie = useNixieClient();
  const rule = props.rule;
  const nowMs = nixie.now();
  const count = rule.body?.effects?.length ?? 0;

  const words =
    rule.words === null ? null : <RuleWordsText words={rule.words} effects={rule.body?.effects} />;

  const name = props.name ?? `Rule ${rule.rule}, which would not open`;

  return (
    <li aria-label={name} className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <Link
          className={css({
            textStyle: 'listTitle',
            _phone: { textStyle: 'listTitlePhone' },
            color: 'text',
            _hover: { color: 'link', textDecoration: 'underline' },
            display: 'inline-flex',
            gap: '12px',
            alignItems: 'center',
            minHeight: '44px',
            '&::after': {
              content: '""',
              flexShrink: 0,
              width: '9px',
              height: '9px',
              transform: 'rotate(45deg)',
              borderBlockStartWidth: '2px',
              borderInlineEndWidth: '2px',
              borderColor: 'currentColor',
            },
          })}
          params={{ rule: rule.rule }}
          to="/rules/$rule"
        >
          {name}
        </Link>
        <RuleDecision rule={rule} nowMs={nowMs} />
      </div>
      {count > 5 && words !== null && props.isSearching !== true ? (
        <Disclosure label="Full rule" detail={`${String(count)} action patterns`}>
          {words}
        </Disclosure>
      ) : (
        words
      )}
      <RuleFacts nowMs={nowMs} rule={rule} />
    </li>
  );
}
