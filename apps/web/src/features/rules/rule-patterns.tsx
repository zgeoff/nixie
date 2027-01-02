import { FactList } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { formatActionGroup } from './rule-form/format-action-group.ts';

interface RulePatternsProps {
  readonly effects: readonly string[];
}

const patternsStyles = css({ columnGap: '4', display: 'flex', flexWrap: 'wrap', rowGap: '1' });

// Each pattern in full under its group, so a few never read as the whole group.
export function RulePatterns(props: RulePatternsProps): ReactNode {
  return (
    <FactList
      facts={[...Map.groupBy(props.effects, formatActionGroup)].map(([group, patterns]) => ({
        label: group,
        value: (
          <ul aria-label={group} className={patternsStyles}>
            {patterns.map((pattern, index) => (
              <li key={index}>
                <code>{pattern}</code>
              </li>
            ))}
          </ul>
        ),
      }))}
    />
  );
}
