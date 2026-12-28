import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import userEvent from '@testing-library/user-event';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { filesModule } from './files-module.tsx';

test.each([
  { subject: 'files.file', operations: ['files.list', 'files.open'] },
  { subject: 'files.bytes', operations: [] },
  { subject: 'threads.message', operations: [] },
])('it refreshes $operations when nixie erases $subject', (row) => {
  const watched = collectWatchedOperations(filesModule.watches ?? [], 'events.erased', row.subject);

  expect(watched).toStrictEqual(row.operations);
});

test('it refreshes the open file once when both the page and an approval watch it', () => {
  const watched = collectWatchedOperations(
    [
      {
        eventKindPrefix: 'events.erased',
        subjectPrefixes: ['files.file'],
        operations: ['files.open'],
      },
      ...(filesModule.watches ?? []),
    ],
    'events.erased',
    'files.file',
  );

  expect(watched).toStrictEqual(['files.open', 'files.list']);
});

test.each([
  { kind: 'files.saved', operations: ['files.list'] },
  { kind: 'files.opened', operations: ['files.list'] },
  { kind: 'files.staged', operations: [] },
  { kind: 'files.dropped', operations: [] },
  { kind: 'files.removed', operations: [] },
])('it reads $operations again on $kind', (row) => {
  expect(collectWatchedOperations(filesModule.watches ?? [], row.kind)).toStrictEqual(
    row.operations,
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

  await rendered.findByText('No other files match.');
  await user.click(rendered.getByRole('button', { name: 'Images' }));
  await rendered.findByText('No images match.');

  const filtered = router.state.location.href;

  await user.click(rendered.getByRole('button', { name: 'All' }));
  await rendered.findByText(/^No files yet\./u);

  const all = router.state.location.href;

  router.history.back();

  await rendered.findByText('No images match.');

  expect([filtered, all]).toStrictEqual(['/files?kind=image', '/files']);
});

test('it lists every file for a filter it does not know, and takes that filter out of the address', async () => {
  const stub = buildStubNixie({ 'files.list': { files: [], next: null } });
  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/files?kind=unknown'] }),
    routeTree: root.addChildren([...(filesModule.routes?.(root) ?? [])]),
  });

  const rendered = render(<RouterProvider router={router} />, { nixie: stub.nixie });

  await rendered.findByText(/^No files yet\./u);

  expect(router.history.location.href).toBe('/files');
});
