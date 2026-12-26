import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as renderTree } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { YouContext } from '../actors/you-context.ts';
import { BrowserLockContext } from '../lock/browser-lock-context.ts';
import type { BrowserLock } from '../lock/types.ts';
import type { WebModule } from '../modules/types.ts';
import { WebModulesContext } from '../modules/web-modules-context.ts';
import type { NixieClient } from '../types.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { buildStubLock } from './build-stub-lock.ts';

export interface RenderOptions {
  readonly nixie: NixieClient;
  readonly modules?: readonly WebModule<string>[];

  // an open one, when left out
  readonly lock?: BrowserLock;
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
          <BrowserLockContext value={options.lock ?? buildStubLock().lock}>
            <WebModulesContext value={options.modules ?? []}>{ui}</WebModulesContext>
          </BrowserLockContext>
        </YouContext>
      </NixieClientContext>
    </QueryClientProvider>,
  );
}
