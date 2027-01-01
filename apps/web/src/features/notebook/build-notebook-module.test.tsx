import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { buildNotebookModule } from './build-notebook-module.tsx';
import { NOTEBOOK_READS } from './constants.ts';
import { buildMockReadNote } from './test-utils/build-mock-read-note.ts';

function setupTest(...paths: string[]) {
  const root = createRootRoute();

  const notebook = buildNotebookModule({
    linkedRecords: [{ type: 'memory.item', words: 'a memory', to: '/memory' }],
  });

  const stub = buildStubNixie({
    'kernel.actors': [],
    'notebook.read': buildMockReadNote(),
  });

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: paths }),
    routeTree: root.addChildren([...(notebook.routes?.(root) ?? [])]),
  });

  return { ...stub, router };
}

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
    agentID: 'agent-1',
    isSystem: false,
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
  const ctx = setupTest('/notebook/check');

  ctx.updateValue('notebook.list-broken-links', { links: [], total: 0 });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  await expect(rendered.findByText('No link is broken.')).resolves.toBeVisible();

  expect(ctx.calls[0]?.input).toStrictEqual({});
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

test('it searches while you type and keeps the keyboard in the same field', async () => {
  const user = userEvent.setup();
  const ctx = setupTest('/notebook');

  ctx.updateValue('notebook.list', { notes: [], next: null });

  ctx.updateValue('notebook.find', {
    notes: [],
    next: null,
    searchedBy: 'both',
    isMeaningPartial: false,
  });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  await user.type(words, 'willow');
  await rendered.findByText('No note matches.');

  expect(words).toHaveFocus();
  expect(ctx.router.state.location.search).toStrictEqual({ query: 'willow' });
});

test('it clears a pending search and all filters from the address', async () => {
  const user = userEvent.setup();
  const ctx = setupTest('/notebook?tags=wood&retired=true&whose=system');

  ctx.updateValue('notebook.list', { notes: [], next: null });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  await user.type(words, 'ash');
  await user.click(rendered.getByRole('button', { name: 'Reset filters' }));
  await rendered.findByText('The assistant has no notes of its own.');

  expect(ctx.router.state.location.search).toStrictEqual({});
  expect(words).toHaveValue('');
  expect(words).toHaveFocus();
  expect(rendered.getByRole('textbox', { name: 'Tags' })).toHaveValue('');

  expect(rendered.getByRole('link', { name: 'Broken links' })).toHaveAttribute(
    'href',
    '/notebook/check',
  );
});

test('it keeps the space after a word while waiting for more typing', async () => {
  const user = userEvent.setup();
  const ctx = setupTest('/notebook');

  ctx.updateValue('notebook.list', { notes: [], next: null });

  ctx.updateValue('notebook.find', {
    notes: [],
    next: null,
    searchedBy: 'both',
    isMeaningPartial: false,
  });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  await user.type(words, 'silver ');
  await rendered.findByText('No note matches.');
  await user.type(words, 'birch{Enter}');

  await waitFor(() => {
    expect(ctx.router.state.location.search).toStrictEqual({ query: 'silver birch' });
  });
});

test('it returns to the original filters when you go back after a live search', async () => {
  const user = userEvent.setup();
  const ctx = setupTest('/notebook/check', '/notebook?tags=fern');

  ctx.updateValue('notebook.list', { notes: [], next: null });

  ctx.updateValue('notebook.find', {
    notes: [],
    next: null,
    searchedBy: 'both',
    isMeaningPartial: false,
  });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  await user.type(words, 'sage');

  await waitFor(() => {
    expect(ctx.router.state.location.search).toStrictEqual({ tags: 'fern', query: 'sage' });
  });

  await user.type(words, ' leaf');

  await waitFor(() => {
    expect(ctx.router.state.location.search).toStrictEqual({ tags: 'fern', query: 'sage leaf' });
  });

  await user.click(rendered.getByRole('button', { name: 'Search' }));

  ctx.router.history.back();

  await waitFor(() => {
    expect(ctx.router.state.location.href).toBe('/notebook?tags=fern');
  });

  expect(words).toHaveValue('');
  expect(rendered.getByRole('textbox', { name: 'Tags' })).toHaveValue('fern');
});
