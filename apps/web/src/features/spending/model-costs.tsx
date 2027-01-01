import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatCost } from './format-cost.ts';
import type { Shown, ShownModelCost } from './types.ts';

export interface ModelCostsProps {
  readonly models: readonly ShownModelCost[];
  readonly shown: Shown;
}

const table = css({
  fontSize: 'sm',
  width: 'full',
  tableLayout: 'fixed',
  fontVariantNumeric: 'tabular-nums',
  overflowWrap: 'anywhere',
  '& th, & td': {
    paddingBlock: '13px',
    paddingInline: '5px',
    textAlign: 'end',
    verticalAlign: 'top',
    borderBottomWidth: '1px',
    borderColor: 'border.hairline',
  },
  '& th:first-child': { textAlign: 'start', width: '36%', paddingInlineStart: '0' },
  '& thead': { color: 'text.muted', textStyle: 'noteStrong' },
  '& tbody th': { textStyle: 'menuItem' },
  '& td': { textStyle: 'listDetail', color: 'text', _phone: { fontSize: '14px' } },
});

// What each model cost, by its provider.
export function ModelCosts(props: ModelCostsProps): ReactNode {
  const byProvider = Map.groupBy(props.models, (model) => model.provider);

  return (
    <section aria-labelledby="spending-models" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="spending-models">
        Models
      </h2>
      <p className={pageStyles.muted}>
        These are list prices. On a plan, you pay for the plan and not for each request.
      </p>
      {byProvider.size === 0 ? <p>No model has run this month.</p> : null}
      {[...byProvider].map(([provider, models]) => (
        <table className={table} key={provider}>
          <caption
            className={css({ textStyle: 'panelTitle', textAlign: 'start', paddingBlock: '8px' })}
          >
            {provider}
          </caption>
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col">Today</th>
              <th scope="col">This month</th>
            </tr>
          </thead>
          <tbody>
            {models.map((model) => (
              <tr key={model.model}>
                <th scope="row">{model.model}</th>
                <td>{formatCost(model.today, model.unpricedToday, props.shown)}</td>
                <td>{formatCost(model.thisMonth, model.unpricedThisMonth, props.shown)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </section>
  );
}
