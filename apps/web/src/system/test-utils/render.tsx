import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as renderTree } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import type { PropsWithChildren, ReactElement } from 'react';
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

// Renders what a signed-in page holds, with the contexts the app gives every page but its router. A
// rerender keeps the contexts.
export function render(ui: ReactElement, options: RenderOptions): RenderResult {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { networkMode: 'always' } },
  });

  const you = { id: 'actor-you', label: 'You' };
  const lock = options.lock ?? buildStubLock().lock;
  const modules = options.modules ?? [];

  return renderTree(ui, {
    wrapper: (props: PropsWithChildren) => (
      <QueryClientProvider client={queryClient}>
        <NixieClientContext value={options.nixie}>
          <YouContext value={you}>
            <BrowserLockContext value={lock}>
              <WebModulesContext value={modules}>{props.children}</WebModulesContext>
            </BrowserLockContext>
          </YouContext>
        </NixieClientContext>
      </QueryClientProvider>
    ),
  });
}
