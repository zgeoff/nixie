import { buildQueryUtils } from '@heynixie/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { RenderHookResult } from '@testing-library/react';
import { renderHook as renderHookWithTestingLibrary } from '@testing-library/react';
import { systemClock } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import type { PropsWithChildren } from 'react';
import { buildBrowserClient } from '../client/build-browser-client';
import { DeviceFeedProvider } from '../device/device-feed-provider';
import { LiveProvider } from '../live/live-provider';
import { NixieClientContext } from '../utils/nixie-client-context';
import type { StartTimer } from '../utils/start-platform-timer';
import { sendTestRequest } from './send-test-request';

export interface RenderHookOptions {
  // the time that the page reads; the system clock when it is unset
  readonly clock?: Clock;

  // runs the live stream's reconnect delays and its fallback period
  readonly startTimer?: StartTimer;
}

export function renderHook<Result>(
  hook: () => Result,
  options: RenderHookOptions = {},
): RenderHookResult<Result, unknown> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const client = buildBrowserClient(sendTestRequest);

  return renderHookWithTestingLibrary(hook, {
    wrapper: (props: Readonly<PropsWithChildren>) => (
      <QueryClientProvider client={queryClient}>
        <NixieClientContext
          value={{
            client,
            clock: options.clock ?? systemClock,
            queryUtils: buildQueryUtils(client),
          }}
        >
          <LiveProvider
            {...(options.startTimer === undefined ? {} : { startTimer: options.startTimer })}
          >
            <DeviceFeedProvider
              {...(options.startTimer === undefined ? {} : { startTimer: options.startTimer })}
            >
              {props.children}
            </DeviceFeedProvider>
          </LiveProvider>
        </NixieClientContext>
      </QueryClientProvider>
    ),
  });
}
