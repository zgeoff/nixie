import type { AnyRouter } from '@tanstack/react-router';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, waitFor } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import invariant from 'tiny-invariant';
import { burstQuietMs } from '../live/create-burst-gatherer.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import type { WebModule } from '../modules/types.ts';
import type { OperationName } from '../types.ts';
import { UnsentProvider } from '../unsent/unsent-provider.tsx';
import { buildLiveStreams } from './build-live-streams.ts';
import { buildMockWireEvent } from './build-mock-wire-event.ts';
import type { StubNixie } from './build-stub-nixie.ts';
import { buildStubPage } from './build-stub-page.ts';
import type { StubPage } from './build-stub-page.ts';
import { buildStubTimer } from './build-stub-timer.ts';
import { render } from './render.tsx';

export interface LivePagesOptions {
  readonly stub: StubNixie;
  readonly erasedSubject?: { readonly type: string; readonly id: string };
  readonly module: WebModule<string>;
  readonly alongside?: readonly WebModule<string>[];

  // the address that the browser opens at
  readonly path: string;
}

export interface LivePagesResult extends RenderResult {
  readonly router: AnyRouter;

  // the tab, which the test takes off the screen and back
  readonly page: StubPage;

  // Tells the pages of an erase, as a forget in another tab does. They read nothing again yet, because
  // more of the same forget may follow.
  readonly pushErase: () => Promise<void>;

  // Tells the pages of an erase, and waits until they have asked for the operation again.
  readonly readAgainAfterErase: (operation: OperationName) => Promise<void>;

  // Opens the live updates' stream of this number, counted from 1, as nixie does.
  readonly openStream: (number: number) => Promise<void>;
}

// Renders the pages of a module at an address, with the live updates open around them, as they are in
// the app.
export function renderLivePages(options: LivePagesOptions): LivePagesResult {
  const stub = options.stub;
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const page = buildStubPage();
  const rootRoute = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [options.path] }),
    routeTree: rootRoute.addChildren([...(options.module.routes?.(rootRoute) ?? [])]),
  });

  const countReads = (operation: OperationName): number =>
    stub.calls.filter((call) => call.operation === operation).length;

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <RouterProvider router={router} />
      </UnsentProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        page: page.view,
        startTimer: timer.startTimer,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
      },
      modules: [options.module, ...(options.alongside ?? [])],
    },
  );

  const pushErase = (): Promise<void> =>
    act(async () => {
      const stream = streams.opened.at(-1);

      invariant(stream, 'the live updates have opened a stream');

      stream.push({
        kind: 'event',
        event: buildMockWireEvent({
          eventKind: 'events.erased',
          subject: options.erasedSubject ?? {
            type: options.module.subjects?.types[0] ?? 'garden.bed',
            id: 'item-1',
          },
        }),
      });

      await Promise.resolve();
    });

  return {
    ...rendered,
    router,
    page,
    pushErase,
    readAgainAfterErase: async (operation) => {
      const before = countReads(operation);

      await pushErase();

      await waitFor(() => {
        act(() => {
          timer.advance(burstQuietMs);
        });

        invariant(countReads(operation) > before, `the pages have not read ${operation} again`);
      });
    },
    openStream: async (number) => {
      await waitFor(() => {
        invariant(streams.opened.length === number, `stream ${String(number)} is not open yet`);
      });

      streams.opened.at(-1)?.push({ kind: 'opened', feedID: 'feed-1', headSeq: 1 });
    },
  };
}
