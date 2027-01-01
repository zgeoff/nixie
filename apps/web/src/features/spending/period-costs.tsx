import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Ground } from '../../system/design/ground/ground.tsx';
import { CostFigure } from './cost-figure.tsx';
import type { Shown } from './types.ts';

interface PeriodCostsProps {
  readonly label: string;
  readonly costs: readonly {
    readonly label: string;
    readonly dollars: number;
    readonly unpriced: number;
  }[];
  readonly unit: 'charge' | 'request';
  readonly shown: Shown;
  readonly total: boolean;
}

const periods = css({
  display: 'grid',
  gridAutoFlow: 'column',
  gridAutoColumns: 'minmax(0, 1fr)',
  gap: '8px',
  '& > div': { padding: '10px 12px', minWidth: '0' },
  '& dt': { textStyle: 'menuPlace', marginBottom: '4px' },
  '&[data-total=true] > div': {
    backgroundColor: 'bg.slip',
    borderTopRadius: 'block',
  },
  '&[data-total=true] dt': {
    display: 'inline-block',
    textStyle: 'chip',
    borderRadius: 'round',
    backgroundColor: 'bright.sky',
    color: 'text.onBright',
    padding: '2px 10px',
  },
  _phone: {
    gridAutoFlow: 'row',
    gap: '2px',
    '& > div': {
      display: 'grid',
      gridTemplateColumns: 'auto minmax(0,1fr)',
      gap: '10px',
      alignItems: 'baseline',
      padding: '6px 8px',
    },
    '&[data-total=true] > div:not(:first-child)': { borderTopRadius: '0' },
    '& dd': { textAlign: 'end' },
  },
});

export function PeriodCosts(props: PeriodCostsProps): ReactNode {
  return (
    <div>
      <dl className={periods} data-total={props.total} aria-label={props.label}>
        {props.costs.map((cost) => (
          <div key={cost.label}>
            <dt>{cost.label}</dt>
            <dd>
              <CostFigure
                dollars={cost.dollars}
                unpriced={cost.unpriced}
                shown={props.shown}
                unit={props.unit}
              />
            </dd>
          </div>
        ))}
      </dl>
      {props.total ? <Ground /> : null}
    </div>
  );
}
