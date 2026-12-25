import { skipToken, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatModelCost } from './format-model-cost.ts';
import type { Shown, ShownModelCost } from './types.ts';

export interface ModelCostsProps {
  readonly models: readonly ShownModelCost[];
  readonly shown: Shown;
}

const table = css({
  fontSize: 'sm',
  width: 'full',
  '& th, & td': { paddingBlock: '1', textAlign: 'start', verticalAlign: 'top' },
});

// What each model cost, by its provider.
export function ModelCosts(props: ModelCostsProps): ReactNode {
  const nixie = useNixieClient();
  const read: ReadAct = (name, input) => runRead(nixie, name, input);

  const readNames = useWebModules().find(
    (module) => module.readProviderNames !== undefined,
  )?.readProviderNames;

  // The page shows a provider's ID when this read fails.
  const names = useQuery({
    queryKey: ['provider-names'],
    queryFn: readNames === undefined ? skipToken : () => readNames(read),
  });

  const nameProvider = (id: string) =>
    names.data?.find((provider) => provider.id === id)?.name ?? id;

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
            {nameProvider(provider)}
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
