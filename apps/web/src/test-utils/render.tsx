import { buildQueryUtils } from '@heynixie/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { RenderResult } from '@testing-library/react';
import { render as renderWithTestingLibrary } from '@testing-library/react';
import { systemClock } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { buildBrowserClient } from '../client/build-browser-client';
import { DeviceFeedProvider } from '../device/device-feed-provider';
import { LiveProvider } from '../live/live-provider';
import { NixieClientContext } from '../utils/nixie-client-context';
import type { StartTimer } from '../utils/start-platform-timer';
import { sendTestRequest } from './send-test-request';

interface ProvidersProps {
  readonly children: ReactNode;
}

export interface RenderOptions {
  // the time that the page reads; the system clock when it is unset
  readonly clock?: Clock;

  // runs the live stream's reconnect delays and its fallback period
  readonly startTimer?: StartTimer;
}

export function render(ui: ReactNode, options: RenderOptions = {}): RenderResult {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const client = buildBrowserClient(sendTestRequest);

  const nixie = {
    client,
    clock: options.clock ?? systemClock,
    queryUtils: buildQueryUtils(client),
  };

  return renderWithTestingLibrary(ui, {
    wrapper: (props: ProvidersProps) => (
      <QueryClientProvider client={queryClient}>
        <NixieClientContext value={nixie}>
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
