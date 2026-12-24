import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { notebookModule } from './notebook-module.tsx';
import { buildMockReadNote } from './test-utils/build-mock-read-note.ts';

function setupTest(path: string) {
  const root = createRootRoute();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'notebook.read': { kind: 'private', noteID: 'note-1' },
  });

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    routeTree: root.addChildren([...(notebookModule.routes?.(root) ?? [])]),
  });

  return { ...stub, router };
}

test('it shows a private note once you turn the switch on, and drops it once the address has no switch', async () => {
  const user = userEvent.setup();
  const ctx = setupTest('/notebook/note-1');
  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const show = await rendered.findByRole('button', { name: 'Show private' });

  ctx.updateValue('notebook.read', buildMockReadNote({ isPrivate: true, body: null }));

  await user.click(show);
  await rendered.findByRole('heading', { name: 'Spare key' });

  const href = ctx.router.state.location.href;

  ctx.updateValue('notebook.read', { kind: 'private', noteID: 'note-1' });

  act(() => {
    ctx.router.history.back();
  });

  await rendered.findByRole('heading', { name: 'This note is private' });

  expect({ href, title: rendered.queryByText('Spare key') }).toStrictEqual({
    href: '/notebook/note-1?private=true',
    title: null,
  });
});

test('it reads the broken links at an address of their own', async () => {
  const ctx = setupTest('/notebook/check?private=true');

  ctx.updateValue('notebook.list-broken-links', { links: [], total: 0 });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  await expect(rendered.findByText('No link is broken.')).resolves.toBeVisible();

  expect(ctx.calls[0]?.input).toStrictEqual({ showPrivate: true });
});

test('it forgets a note through the notebook, which tells the assistant', () => {
  expect(notebookModule.forgets?.({ type: 'notebook.note', id: 'note-1' })).toStrictEqual({
    operation: 'notebook.forget',
    input: { noteID: 'note-1' },
  });
});

test('it reads the links of a note again when a forget erases what they point at', () => {
  expect(collectWatchedOperations(notebookModule.watches ?? [], 'events.erased')).toStrictEqual([
    'notebook.read',
    'notebook.list-broken-links',
  ]);
});
