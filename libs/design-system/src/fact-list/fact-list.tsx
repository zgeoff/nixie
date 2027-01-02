import type { ReactNode } from 'react';
import { css } from '../styled-system/css';

const listStyles = css({
  display: 'flex',
  flexDirection: 'column',
  minWidth: '0',
  textStyle: 'reason',
});

const factStyles = css({
  '& + div': { borderTopWidth: '1px' },
  borderColor: 'border.hairline',
  columnGap: '4',
  display: 'grid',
  gridTemplateColumns: { base: 'minmax(0, 1fr)', sm: 'clamp(7rem, 30%, 12rem) minmax(0, 1fr)' },
  paddingBlock: '2',
  rowGap: '1',
});

interface FactListProps {
  readonly facts: readonly { readonly label: string; readonly value: ReactNode }[];
}

// What is known about one thing, each value beside its name
export function FactList(props: FactListProps): ReactNode {
  return (
    <dl className={listStyles}>
      {props.facts.map((fact) => (
        <div className={factStyles} key={fact.label}>
          <dt className={css({ color: 'text.muted', overflowWrap: 'anywhere' })}>{fact.label}</dt>
          <dd className={css({ minWidth: '0', overflowWrap: 'anywhere' })}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}
