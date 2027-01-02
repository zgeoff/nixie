import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import type { DescriptionChange } from './collect-description-changes.ts';

export interface DescriptionChangesProps {
  readonly changes: readonly DescriptionChange[];
  readonly isStale: boolean;
}

const changed = css({
  backgroundColor: 'bg.raised',
  borderRadius: 'panelField',
  textStyle: 'noteStrong',
  padding: '3',

  // clear of the screen's edge, where a part of a pixel would be cut off
  scrollMargin: '2',
});

const list = css({
  display: 'grid',
  gap: '2',
  '& dt': { fontWeight: 'medium' },
  '& dd': { overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' },
});

// Each changed line of a card, as it read before and as it reads now.
export function DescriptionChanges(props: DescriptionChangesProps): ReactNode {
  const changedRef = useRef<HTMLDivElement>(null);

  // The card can be taller than the screen, and the press was at its end.
  useEffect(() => {
    if (props.isStale) {
      changedRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [props.isStale]);

  return (
    <div aria-label="What changed" className={changed} ref={changedRef} role="alert">
      <p>This changed after you opened it. Check it before you answer.</p>
      {props.changes.length === 0 ? null : (
        <dl className={list}>
          {props.changes.map((change, index) => (
            <div key={index}>
              <dt>{change.label}</dt>
              <dd>
                Before: {change.before === null ? <em>nothing</em> : <del>{change.before}</del>}
              </dd>
              <dd>Now: {change.after === null ? <em>nothing</em> : <ins>{change.after}</ins>}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
