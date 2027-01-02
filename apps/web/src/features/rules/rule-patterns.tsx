import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { formatActionGroup } from './rule-form/format-action-group.ts';

interface RulePatternsProps {
  readonly effects: readonly string[];
}

export function RulePatterns(props: RulePatternsProps): ReactNode {
  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,15rem),1fr))',
        gap: '3',
        marginTop: '3',
      })}
    >
      {[...Map.groupBy(props.effects, formatActionGroup)].map(([group, patterns]) => (
        <div key={group}>
          <h4 className={css({ textStyle: 'noteStrong', color: 'text.muted', marginBottom: '1' })}>
            {group}
          </h4>
          <ul
            aria-label={group}
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              gap: '1',
              listStyleType: 'none',
              '& li': {
                paddingBlock: '1',
                paddingInline: '2',
                backgroundColor: 'bg.slip',
                borderRadius: 'panelField',
                overflowWrap: 'anywhere',
                fontSize: 'sm',
              },
            })}
          >
            {patterns.map((pattern, index) => (
              <li key={index}>
                <code>{pattern}</code>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
