import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { formatConversion } from './format-amount.ts';
import { formatCost } from './format-cost.ts';
import type { Shown } from './types.ts';

interface CostFigureProps {
  readonly dollars: number;
  readonly unpriced: number;
  readonly shown: Shown;
  readonly unit: 'charge' | 'request';
}

const detail = css({ display: 'block', textStyle: 'note', color: 'text.muted' });

export function CostFigure(props: CostFigureProps): ReactNode {
  const conversion = formatConversion(props.dollars, props.shown);
  const unpriced = props.unpriced;

  return (
    <span className={css({ fontVariantNumeric: 'tabular-nums', textStyle: 'panelTitle' })}>
      <span data-amount="">{formatCost(props.dollars, unpriced)}</span>
      {conversion !== null && (props.dollars > 0 || unpriced === 0) ? (
        <span className={detail}>
          {conversion}
          {unpriced > 0 ? ' for the known part' : ''}
        </span>
      ) : null}
      {unpriced > 0 ? (
        <span className={detail}>
          {unpriced} {props.unit}
          {unpriced === 1 ? '' : 's'} without a price
        </span>
      ) : null}
    </span>
  );
}
