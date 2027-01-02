import { Disclosure, Row, Stack } from '@heynixie/design-system';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { RuleDecision } from './rule-decision.tsx';
import { RuleFacts } from './rule-facts.tsx';
import { RuleWordsText } from './rule-words-text.tsx';
import type { ListedRule } from './types.ts';

export interface RuleSummaryProps {
  readonly rule: ListedRule;
  readonly isSearching?: boolean;
}

// One rule of a list: its name, what it does, its words and the facts about it.
export function RuleSummary(props: RuleSummaryProps): ReactNode {
  const nixie = useNixieClient();
  const rule = props.rule;
  const count = rule.body?.effects?.length ?? 0;

  const words =
    rule.words === null ? null : <RuleWordsText words={rule.words} effects={rule.body?.effects} />;

  const name = rule.body?.name ?? `Rule ${rule.rule}, which would not open`;

  return (
    <Row
      aria-label={name}
      mark={<RuleDecision rule={rule} />}
      title={
        <Link params={{ rule: rule.rule }} to="/rules/$rule">
          {name}
        </Link>
      }
    >
      <Stack gap="tight">
        {count > 5 && words !== null && props.isSearching !== true ? (
          <Disclosure label="Full rule" detail={`${String(count)} action patterns`}>
            {words}
          </Disclosure>
        ) : (
          words
        )}
        <RuleFacts nowMs={nixie.now()} rule={rule} />
      </Stack>
    </Row>
  );
}
