import type { AnyRouter } from '@tanstack/react-router';
import {
  Outlet,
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
import { PopupThreadsProvider } from '../questions/popup-threads-provider.tsx';
import { QuestionPopup } from '../questions/question-popup.tsx';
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
  readonly module: WebModule<string>;

  // the address that the browser opens at
  readonly path: string;

  // draws the module's provider and the approval pop-up around the pages, as the app does
  readonly isFramed?: boolean;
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

  // Tells the pages of an event of this kind, as nixie does after a change.
  readonly pushEvent: (eventKind: string) => Promise<void>;

  // Tells the pages of an event, and waits until they have asked for the operation again.
  readonly readAgainAfter: (eventKind: string, operation: OperationName) => Promise<void>;

  // Passes this much of the page's time, such as the wait on a new card's buttons.
  readonly passTime: (durationMs: number) => void;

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
  const Provider = options.isFramed === true ? options.module.Provider : undefined;

  const frame =
    options.isFramed === true
      ? {
          component: () => (
            <PopupThreadsProvider>
              <QuestionPopup />
              <Outlet />
            </PopupThreadsProvider>
          ),
        }
      : {};

  const rootRoute = createRootRoute(frame);

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [options.path] }),
    routeTree: rootRoute.addChildren([...(options.module.routes?.(rootRoute) ?? [])]),
  });

  const countReads = (operation: OperationName): number =>
    stub.calls.filter((call) => call.operation === operation).length;

  const pages = <RouterProvider router={router} />;

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        {Provider === undefined ? pages : <Provider onSignedOut={() => {}}>{pages}</Provider>}
      </UnsentProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        page: page.view,
        startTimer: timer.startTimer,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
      },
      modules: [options.module],
    },
  );

  const pushEvent = (eventKind: string): Promise<void> =>
    act(async () => {
      const stream = streams.opened.at(-1);

      invariant(stream, 'the live updates have opened a stream');

      stream.push({
        kind: 'event',
        event: buildMockWireEvent({
          eventKind,
          subject: { type: options.module.subjects?.types[0] ?? 'garden.bed', id: 'item-1' },
        }),
      });

      await Promise.resolve();
    });

  const pushErase = (): Promise<void> => pushEvent('events.erased');

  const readAgainAfter = async (eventKind: string, operation: OperationName): Promise<void> => {
    const before = countReads(operation);

    await pushEvent(eventKind);

    await waitFor(() => {
      act(() => {
        timer.advance(burstQuietMs);
      });

      invariant(countReads(operation) > before, `the pages have not read ${operation} again`);
    });
  };

  return {
    ...rendered,
    router,
    page,
    pushErase,
    readAgainAfterErase: (operation) => readAgainAfter('events.erased', operation),
    pushEvent,
    readAgainAfter,
    passTime: (durationMs) => {
      act(() => {
        timer.advance(durationMs);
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
