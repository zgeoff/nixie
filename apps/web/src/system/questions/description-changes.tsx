import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import type { DescriptionChange } from './collect-description-changes.ts';

export interface DescriptionChangesProps {
  readonly changes: readonly DescriptionChange[];
}

const list = css({
  display: 'grid',
  gap: '2',
  '& dt': { fontWeight: 'medium' },
  '& dd': { overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' },
});

// Each changed line of a card, as it read before and as it reads now.
export function DescriptionChanges(props: DescriptionChangesProps): ReactNode {
  return props.changes.length === 0 ? null : (
    <dl className={list}>
      {props.changes.map((change, index) => (
        <div key={index}>
          <dt>{change.label}</dt>
          <dd>Before: {change.before === null ? <em>nothing</em> : <del>{change.before}</del>}</dd>
          <dd>Now: {change.after === null ? <em>nothing</em> : <ins>{change.after}</ins>}</dd>
        </div>
      ))}
    </dl>
  );
}
