import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, waitFor } from '@testing-library/react';
import { burstQuietMs } from '../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { buildWalletModule } from './build-wallet-module.tsx';
import { buildMockWallet } from './test-utils/build-mock-wallet.ts';

function setupTest() {
  const stub = buildStubNixie({ 'wallet.read': buildMockWallet('Replacement kettle') });
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const walletModule = buildWalletModule({ cardsPage: '/cards' });
  const rootRoute = createRootRoute();

  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <main>Home</main>,
  });

  // The live updates stay open around the pages, as they do in the app.
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/wallet'] }),
    routeTree: rootRoute.addChildren([home, ...(walletModule.routes?.(rootRoute) ?? [])]),
  });

  // Tells the page of an erase, as a forget in another tab does.
  const pushErase = (type = 'wallet.item'): void => {
    streams.opened[0]?.push({
      kind: 'event',
      event: buildMockWireEvent({
        eventKind: 'events.erased',
        subject: { type, id: 'subject-1' },
      }),
    });
  };

  const countReads = (): number =>
    stub.calls.filter((call) => call.operation === 'wallet.read').length;

  return {
    stub,
    openPage: (to: '/' | '/wallet') =>
      act(async () => {
        await router.navigate({ to });
      }),
    pushErase,
    passBurst: () => {
      timer.advance(burstQuietMs);
    },

    // Tells the page of an erase, and waits until the page has read the wallet again.
    readAgainAfterErase: async (type = 'wallet.item') => {
      const before = countReads();

      pushErase(type);

      await waitFor(() => {
        timer.advance(burstQuietMs);

        expect(countReads()).toBeGreaterThan(before);
      });
    },
    render: () =>
      render(
        <LiveProvider onRefused={() => {}}>
          <RouterProvider router={router} />
        </LiveProvider>,
        {
          nixie: {
            ...stub.nixie,
            startTimer: timer.startTimer,
            client: { ...stub.nixie.client, follow: streams.clientFollow },
          },
          modules: [
            walletModule,
            {
              name: 'wallet-cards',
              watches: [
                {
                  eventKindPrefix: 'events.erased',
                  subjectPrefixes: ['cards.entry'],
                  operations: ['wallet.read'],
                },
              ],
            },
          ],
        },
      ),
  };
}

test('it hides an erased card label and ignores an older wallet response', async () => {
  const ctx = setupTest();
  const wallet = buildMockWallet('Replacement kettle');

  const before = {
    ...wallet,
    cards: [
      {
        entryID: 'subject-1',
        groupID: 'group-1',
        label: 'Travel card',
        isLocked: false,
        spent: '28.31 USD',
      },
    ],
  };

  ctx.stub.updateValue('wallet.read', before);

  const rendered = ctx.render();

  await rendered.findByText('Travel card');

  const late = ctx.stub.hold('wallet.read');

  await ctx.readAgainAfterErase('cards.entry');

  expect(rendered.queryByText('Travel card')).toBeNull();

  ctx.stub.release('wallet.read');

  ctx.stub.updateValue('wallet.read', {
    ...wallet,
    page: { shops: [], forgottenCards: '28.31 USD', unpriced: 0, details: [] },
  });

  await ctx.readAgainAfterErase('cards.entry');
  await rendered.findByText('Forgotten cards');

  ctx.stub.updateValue('wallet.read', before);
  late.resolve();

  await rendered.findByText('Replacement kettle');

  expect(rendered.queryByText('Travel card')).toBeNull();
});

test('it shows none of the words of a purchase forgotten elsewhere when you go back to the wallet', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByText('Replacement kettle');
  await ctx.openPage('/');
  await rendered.findByText('Home');

  ctx.pushErase();
  ctx.passBurst();

  // nixie has not answered yet when the page draws again
  ctx.stub.hold('wallet.read');

  await ctx.openPage('/wallet');
  await rendered.findByRole('heading', { name: 'Wallet' });

  expect(rendered.queryByText('Replacement kettle')).toBeNull();
  expect(rendered.getByText('Loading the purchases…')).toBeInTheDocument();
});

test('it shows none of the words of a purchase when you left while nixie read the wallet again', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByText('Replacement kettle');

  // the answer to this read never comes
  ctx.stub.hold('wallet.read');

  await ctx.readAgainAfterErase();
  await ctx.openPage('/');
  await rendered.findByText('Home');
  await ctx.openPage('/wallet');
  await rendered.findByRole('heading', { name: 'Wallet' });

  expect(rendered.queryByText('Replacement kettle')).toBeNull();
  expect(rendered.getByText('Loading the purchases…')).toBeInTheDocument();
});

test('it keeps the words of a forgotten purchase away when a later read fails', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByText('Replacement kettle');

  ctx.stub.updateValue('wallet.read', buildMockWallet(null));

  await ctx.readAgainAfterErase();
  await rendered.findByText('Something you forgot');

  ctx.stub.updateResult('wallet.read', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await ctx.readAgainAfterErase();
  await rendered.findByText(/^The purchases did not load\./u);

  expect(rendered.queryByText('Replacement kettle')).toBeNull();
});

test('it keeps the words of a forgotten purchase away when an answer from before the forget comes late', async () => {
  const ctx = setupTest();
  const late = ctx.stub.hold('wallet.read');
  const rendered = ctx.render();

  await rendered.findByText('Loading the purchases…');

  ctx.stub.release('wallet.read');
  ctx.stub.updateValue('wallet.read', buildMockWallet(null));

  await ctx.readAgainAfterErase();
  await rendered.findByText('Something you forgot');

  ctx.stub.updateValue('wallet.read', buildMockWallet('Replacement kettle'));
  late.resolve();

  // the late answer has landed by the time the page reads again, and that read never ends
  await rendered.findByText('Something you forgot');

  ctx.stub.hold('wallet.read');

  await ctx.readAgainAfterErase();

  expect(rendered.queryByText('Replacement kettle')).toBeNull();
});

test('it takes the words of a purchase away when the first read after a forget elsewhere fails', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByText('Replacement kettle');

  ctx.stub.updateResult('wallet.read', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await ctx.readAgainAfterErase();
  await rendered.findByText(/^The purchases did not load\./u);

  expect(rendered.queryByText('Replacement kettle')).toBeNull();
});
