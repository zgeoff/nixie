import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Ground } from '../../system/design/ground/ground.tsx';
import { CostFigure } from './cost-figure.tsx';
import { formatCost } from './format-cost.ts';
import type { ChargeSearch, Shown } from './types.ts';

interface PeriodCostsProps {
  readonly label: string;
  readonly costs: readonly {
    readonly label: string;
    readonly charges?: ChargeSearch | undefined;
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
  '& > div': { padding: '10px 12px', minWidth: '0', position: 'relative' },
  '& a': {
    color: 'link',
    '& [data-amount]': {
      textDecorationLine: 'underline',
      textUnderlineOffset: '4px',
      textDecorationThickness: '1px',
    },
    _after: { content: '""', position: 'absolute', inset: 0, borderRadius: 'block' },
    _hoverable: { _hover: { '& [data-amount]': { textDecorationThickness: '2px' } } },
    _focusVisible: { outline: 'none', _after: { outline: '3px solid {colors.border.focus}' } },
  },
  '& > div:has(a)': { minHeight: '44px' },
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
        {props.costs.map((cost) => {
          const amount = (
            <CostFigure
              dollars={cost.dollars}
              unpriced={cost.unpriced}
              shown={props.shown}
              unit={props.unit}
            />
          );

          return (
            <div key={cost.label}>
              <dt>{cost.label}</dt>
              <dd>
                {cost.charges === undefined ? (
                  amount
                ) : (
                  <Link
                    data-tool={cost.charges.tool}
                    data-period={cost.charges.period}
                    aria-label={`${props.label}, ${cost.label}, ${formatCost(cost.dollars, cost.unpriced)} in charges`}
                    to="/spending"
                    search={cost.charges}
                  >
                    {amount}
                  </Link>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {props.total ? <Ground /> : null}
    </div>
  );
}
