import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildTotalDollars } from './build-total-dollars.ts';
import { CostFigure } from './cost-figure.tsx';
import { PeriodCosts } from './period-costs.tsx';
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
        Estimates use list prices. If your plan covers a request, you pay for the plan instead.
      </p>
      {byProvider.size === 0 ? <p>No model has run this month.</p> : null}
      {props.models.length > 1 ? (
        <PeriodCosts
          label="All models at list prices"
          unit="request"
          shown={props.shown}
          total
          costs={[
            {
              label: 'Today',
              dollars: buildTotalDollars(props.models.map((model) => model.today)),
              unpriced: props.models.reduce((sum, model) => sum + model.unpricedToday, 0),
            },
            {
              label: 'This month',
              dollars: buildTotalDollars(props.models.map((model) => model.thisMonth)),
              unpriced: props.models.reduce((sum, model) => sum + model.unpricedThisMonth, 0),
            },
          ]}
        />
      ) : null}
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
                <td>
                  <CostFigure
                    dollars={model.today}
                    unpriced={model.unpricedToday}
                    shown={props.shown}
                    unit="request"
                  />
                </td>
                <td>
                  <CostFigure
                    dollars={model.thisMonth}
                    unpriced={model.unpricedThisMonth}
                    shown={props.shown}
                    unit="request"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </section>
  );
}
