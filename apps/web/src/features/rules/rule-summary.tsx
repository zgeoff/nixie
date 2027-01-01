import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatRuling } from './format-ruling.ts';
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
  const count = rule.body?.effects?.length ?? 0;
  const words = rule.words === null ? null : <RuleWordsText words={rule.words} />;
  const name = props.name ?? `Rule ${rule.rule}, which would not open`;

  return (
    <li aria-label={name} className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <Link
          className={css({
            textStyle: 'panelTitle',
            color: 'text',
            _hover: { color: 'link', textDecoration: 'underline' },
            paddingBlock: '6px',
          })}
          params={{ rule: rule.rule }}
          to="/rules/$rule"
        >
          {name}
        </Link>
        {rule.body === null ? null : (
          <span
            className={css({
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              textStyle: 'noteStrong',
              backgroundColor: 'bg.slip',
              borderRadius: 'round',
              paddingInline: '12px',
              paddingBlock: '6px',
              '&[data-ruling]::before': {
                content: '""',
                width: '14px',
                height: '10px',
                borderRadius: '4px',
                backgroundColor: 'bright.sky',
              },
              '&[data-ruling=ask]::before': { backgroundColor: 'bright.yellow' },
              '&[data-ruling=deny]::before': { backgroundColor: 'bright.pink' },
            })}
            data-ruling={rule.state === 'active' ? rule.body.ruling : undefined}
          >
            {rule.state === 'retired' ? 'Retired · ' : ''}
            {formatRuling(rule.body.ruling)}
          </span>
        )}
      </div>
      {count > 5 && words !== null && props.isSearching !== true ? (
        <Disclosure label="Full rule" detail={`${String(count)} action patterns`}>
          {words}
        </Disclosure>
      ) : (
        words
      )}
      <RuleFacts nowMs={nixie.now()} rule={rule} />
    </li>
  );
}
