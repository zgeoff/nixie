import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { buildMomentsModule } from './build-moments-module.tsx';
import { buildMockMomentRead } from './test-utils/build-mock-moment-read.ts';
import { buildMockMomentSummary } from './test-utils/build-mock-moment-summary.ts';

test('it keeps focus for the next search after clearing the words and follows browser history', async () => {
  const root = createRootRoute();
  const moments = buildMomentsModule({ memory: null });

  const stub = buildStubNixie({
    'moments.find': { moments: [], next: null, isMeaningReady: true },
  });

  const history = createMemoryHistory({ initialEntries: ['/moments?query=bulbs&retired=true'] });

  const router = createRouter({
    history,
    routeTree: root.addChildren([...(moments.routes?.(root) ?? [])]),
  });

  const user = userEvent.setup();
  const page = render(<RouterProvider router={router} />, { nixie: stub.nixie });

  const clear = await page.findByRole('button', { name: 'Clear the search' });

  await user.click(clear);

  await waitFor(() => {
    expect(router.state.location.search).toStrictEqual({ retired: true });
  });

  await user.keyboard('crocus');

  expect(page.getByRole('searchbox', { name: 'Words' })).toHaveValue('crocus');

  history.back();

  await waitFor(() => {
    expect(page.getByRole('searchbox', { name: 'Words' })).toHaveValue('bulbs');
  });
});

test('it returns to the filtered list from a moment', async () => {
  const root = createRootRoute();
  const moments = buildMomentsModule({ memory: null });

  const stub = buildStubNixie({
    'moments.find': { moments: [buildMockMomentSummary()], next: null, isMeaningReady: true },
    'moments.read': buildMockMomentRead(),
    'kernel.actors': [],
  });

  const history = createMemoryHistory({
    initialEntries: ['/moments?query=garden&retired=true&whose=system'],
  });

  const router = createRouter({
    history,
    routeTree: root.addChildren([...(moments.routes?.(root) ?? [])]),
  });

  const user = userEvent.setup();
  const page = render(<RouterProvider router={router} />, { nixie: stub.nixie });

  const open = await page.findByRole('link', { name: 'How the garden gets watered' });

  await user.click(open);

  const back = await page.findByRole('link', { name: 'Moments' });

  await user.click(back);

  const query = await page.findByRole('searchbox', { name: 'Words' });

  expect(query).toHaveValue('garden');

  expect(router.state.location.search).toStrictEqual({
    query: 'garden',
    retired: true,
    whose: 'system',
  });
});

test('it keeps a trailing space when the automatic search updates the address', async () => {
  const root = createRootRoute();
  const moments = buildMomentsModule({ memory: null });
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'moments.find': { moments: [], next: null, isMeaningReady: true },
  });

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/moments'] }),
    routeTree: root.addChildren([...(moments.routes?.(root) ?? [])]),
  });

  const user = userEvent.setup();

  const page = render(<RouterProvider router={router} />, {
    nixie: { ...stub.nixie, startTimer: timer.startTimer },
  });

  const search = await page.findByRole('searchbox', { name: 'Words' });

  await user.type(search, 'rose ');

  act(() => {
    timer.advance(300);
  });

  await page.findByRole('button', { name: 'Clear filters' });
  await user.keyboard('beds');

  expect(search).toHaveValue('rose beds');
});
