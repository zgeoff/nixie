import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as renderTree } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { YouContext } from '../actors/you-context.ts';
import type { WebModule } from '../modules/types.ts';
import { WebModulesContext } from '../modules/web-modules-context.ts';
import type { NixieClient } from '../types.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';

export interface RenderOptions {
  readonly nixie: NixieClient;
  readonly modules?: readonly WebModule[];
}

// Renders what a signed-in page holds, with the contexts the app gives every page but its router.
export function render(ui: ReactElement, options: RenderOptions): RenderResult {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { networkMode: 'always' } },
  });

  return renderTree(
    <QueryClientProvider client={queryClient}>
      <NixieClientContext value={options.nixie}>
        <YouContext value={{ id: 'actor-you', label: 'You' }}>
          <WebModulesContext value={options.modules ?? []}>{ui}</WebModulesContext>
        </YouContext>
      </NixieClientContext>
    </QueryClientProvider>,
  );
}
