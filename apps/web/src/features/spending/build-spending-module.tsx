import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { SpendingPage } from './spending-page.tsx';

export interface SpendingModuleOptions {
  // The name of each model provider by its ID, from whoever keeps the providers.
  readonly useProviderNames: () => ReadonlyMap<string, string>;
}

export function buildSpendingModule(options: SpendingModuleOptions): WebModule<'spending'> {
  const useProviderNames = options.useProviderNames;
  const SpendingRoute = (): ReactNode => <SpendingPage providerNames={useProviderNames()} />;

  return {
    name: 'spending',
    nav: [{ label: 'Spending', to: '/spending' }],
    needs: ['spending.read'],
    routes: (root: AnyRoute) => [
      createRoute({ getParentRoute: () => root, path: '/spending', component: SpendingRoute }),
    ],
    watches: [
      { eventKindPrefix: 'spending.', operations: ['spending.read', 'spending.list-charges'] },
    ],
  };
}
