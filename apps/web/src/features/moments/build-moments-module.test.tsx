import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { buildMomentsModule } from './build-moments-module.tsx';

test('it keeps focus for the next search after clearing the words and follows browser history', async () => {
  const root = createRootRoute();
  const moments = buildMomentsModule({ memory: null, wordTypes: [] });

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
