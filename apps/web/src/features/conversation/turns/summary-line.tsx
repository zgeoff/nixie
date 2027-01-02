import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { RuleLine } from '../rule-line.tsx';
import { formatSummary } from './format-summary.ts';
import type { TurnEntry } from './types.ts';

export interface SummaryLineProps {
  readonly entry: Extract<TurnEntry, { kind: 'summary' }>;
}

const line = css({
  _after: { borderTopWidth: '1px', content: '""', flex: '1' },
  _before: { borderTopWidth: '1px', content: '""', flex: '1' },
  alignItems: 'center',
  color: 'textMuted',
  cursor: 'pointer',
  display: 'flex',
  fontSize: 'xs',
  gap: '2',
  paddingBlock: '1',
});

const arrow = css({
  'details[open] > summary > &': { transform: 'rotate(90deg)' },
  fontSize: '2xs',
  lineHeight: '1',
});

const words = css({ overflowWrap: 'anywhere', paddingBlock: '2', whiteSpace: 'pre-wrap' });

// Where a summary took the place of older messages. It opens to the summary, unless its words are
// gone.
export function SummaryLine(props: SummaryLineProps): ReactNode {
  const sizes = formatSummary(props.entry.compaction);

  return props.entry.text === null ? (
    <RuleLine label="summary">{sizes}</RuleLine>
  ) : (
    <li>
      <details aria-label="summary" role="note">
        <summary className={line}>
          <span aria-hidden="true" className={arrow}>
            ▸
          </span>
          <span>{sizes}</span>
        </summary>
        <p className={words}>{props.entry.text}</p>
      </details>
    </li>
  );
}
