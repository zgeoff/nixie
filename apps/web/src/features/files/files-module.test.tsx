import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import userEvent from '@testing-library/user-event';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { buildFileInfoKey } from './build-file-info-key.ts';
import { filesModule } from './files-module.tsx';

test('it reads the facts of each file a message holds again when nixie erases an event', () => {
  const watched = collectWatchedOperations(filesModule.watches ?? [], 'events.erased');
  const [scope, operation] = buildFileInfoKey('fle_3k9a');

  expect(watched.map((name) => buildOperationKey(name))).toContainEqual([scope, operation]);
});

test('it reads the list again when nixie sends you a file', () => {
  expect(collectWatchedOperations(filesModule.watches ?? [], 'code.file-sent')).toContain(
    'files.list',
  );
});

test('it takes the filter from the address, and keeps each choice there', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'files.list': { files: [], next: null } });
  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/files?kind=other'] }),
    routeTree: root.addChildren([...(filesModule.routes?.(root) ?? [])]),
  });

  const rendered = render(<RouterProvider router={router} />, { nixie: stub.nixie });

  await rendered.findByText('No other files here.');
  await user.click(rendered.getByRole('button', { name: 'Images' }));
  await rendered.findByText('No images here.');

  const filtered = router.state.location.href;

  await user.click(rendered.getByRole('button', { name: 'All' }));
  await rendered.findByText('nixie keeps no files.');

  const all = router.state.location.href;

  router.history.back();

  await rendered.findByText('No images here.');

  expect([filtered, all]).toStrictEqual(['/files?kind=image', '/files']);
});
