import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatModelCost } from './format-model-cost.ts';
import type { Shown, ShownModelCost } from './types.ts';

export interface ModelCostsProps {
  readonly models: readonly ShownModelCost[];

  // By a provider's ID. A provider with no name here shows its ID.
  readonly providerNames: ReadonlyMap<string, string>;
  readonly shown: Shown;
}

const table = css({
  fontSize: 'sm',
  width: 'full',
  '& th, & td': { paddingBlock: '1', textAlign: 'start', verticalAlign: 'top' },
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
          <caption className={css({ fontWeight: 'semibold', textAlign: 'start' })}>
            {props.providerNames.get(provider) ?? provider}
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
                <td>{formatModelCost(model.today, model.unpricedToday, props.shown)}</td>
                <td>{formatModelCost(model.thisMonth, model.unpricedThisMonth, props.shown)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </section>
  );
}
