import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { buildNotebookModule } from './build-notebook-module.tsx';
import { NOTEBOOK_READS } from './constants.ts';
import { buildMockReadNote } from './test-utils/build-mock-read-note.ts';

function setupTest(path: string) {
  const root = createRootRoute();

  const notebook = buildNotebookModule({
    linkedRecords: [{ type: 'memory.item', words: 'a memory', to: '/memory' }],
  });

  const stub = buildStubNixie({
    'kernel.actors': [],
    'notebook.read': { kind: 'private', noteID: 'note-1' },
  });

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    routeTree: root.addChildren([...(notebook.routes?.(root) ?? [])]),
  });

  return { ...stub, router };
}

test('it shows a private note once you turn the switch on, and drops it once the address has no switch', async () => {
  const user = userEvent.setup();
  const ctx = setupTest('/notebook/note-1');
  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const show = await rendered.findByRole('button', { name: 'Show private' });

  ctx.updateValue(
    'notebook.read',
    buildMockReadNote({ isPrivate: true, body: 'Beside the gate.' }),
  );

  await user.click(show);
  await rendered.findByRole('heading', { name: 'Spare key' });
  await rendered.findByText('Beside the gate.');

  const href = ctx.router.state.location.href;

  ctx.updateValue('notebook.read', { kind: 'private', noteID: 'note-1' });

  act(() => {
    ctx.router.history.back();
  });

  await rendered.findByRole('heading', { name: 'This note is private' });

  expect({
    href,
    title: rendered.queryByText('Spare key'),
    body: rendered.queryByText('Beside the gate.'),
  }).toStrictEqual({
    href: '/notebook/note-1?private=true',
    title: null,
    body: null,
  });
});

test('it opens an older version of a note from its history', async () => {
  const user = userEvent.setup();
  const ctx = setupTest('/notebook/note-1');

  ctx.updateValueByInput('notebook.read', (input) =>
    pickField(input, 'version') === 1
      ? buildMockReadNote({ newestVersion: 2, body: 'It is under the blue pot.' })
      : buildMockReadNote({ version: 2, newestVersion: 2, body: 'It is under the red pot.' }),
  );

  ctx.updateValue('notebook.versions', {
    kind: 'versions',
    noteID: 'note-1',
    isPrivate: false,
    versions: [2, 1].map((version) => ({
      version,
      atMs: 1_800_000_000_000,
      actorID: 'actor-you',
      writer: null,
      model: null,
      characters: 25,
    })),
    next: null,
  });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const older = await rendered.findByRole('link', { name: 'Version 1' });

  await user.click(older);
  await rendered.findByText('It is under the blue pot.');

  const history = await rendered.findByRole('region', { name: 'History' });

  expect({
    current: within(history).getByRole('link', { current: 'page' }).textContent,
    newest: rendered.queryByText('It is under the red pot.'),
  }).toStrictEqual({ current: 'Version 1', newest: null });
});

test('it reads the broken links at an address of their own', async () => {
  const ctx = setupTest('/notebook/check?private=true');

  ctx.updateValue('notebook.list-broken-links', { links: [], total: 0 });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  await expect(rendered.findByText('No link is broken.')).resolves.toBeVisible();

  expect(ctx.calls[0]?.input).toStrictEqual({ showPrivate: true });
});

test('it names a broken link by the words the distribution gives its record', async () => {
  const ctx = setupTest('/notebook/check');

  ctx.updateValue('notebook.list-broken-links', {
    links: [
      {
        type: 'cites',
        item: null,
        reason: null,
        fromNoteID: 'note-1',
        title: 'Garden plan',
        editedAtMs: 0,
        isPrivate: false,
        to: { type: 'memory.item', id: 'memory-1' },
      },
    ],
    total: 1,
  });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  await expect(rendered.findByText('links to a memory that is gone')).resolves.toBeVisible();
});

test('it opens a linked record at the page the distribution gives it', async () => {
  const ctx = setupTest('/notebook/note-1');

  ctx.updateValue(
    'notebook.read',
    buildMockReadNote({
      links: [
        {
          type: 'related',
          item: null,
          reason: null,
          to: { type: 'memory.item', id: 'memory-1' },
          title: 'The frost comes in October',
          isGone: false,
          isPrivate: false,
        },
      ],
    }),
  );

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const memory = await rendered.findByRole('link', { name: 'The frost comes in October' });

  expect(memory).toHaveAttribute('href', '/memory');
});

test.each([
  ['notebook.note', NOTEBOOK_READS],
  ['kernel.action', ['notebook.read', 'notebook.list-broken-links']],
  ['threads.message', ['notebook.read', 'notebook.list-broken-links']],
  ['memory.item', ['notebook.read', 'notebook.list-broken-links']],
  ['garden.bed', []],
] as const)('it updates only the notebook reads affected by removing %s', (type, reads) => {
  const notebook = buildNotebookModule({
    linkedRecords: [{ type: 'memory.item', words: 'a memory', to: '/memory' }],
  });

  expect(collectWatchedOperations(notebook.watches ?? [], 'events.erased', type)).toStrictEqual(
    reads,
  );
});
