import { expect, jest, onTestFinished, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { buildNotebookModule } from './build-notebook-module.tsx';
import { NotebookPage } from './notebook-page.tsx';
import type { NotebookSearch } from './types.ts';

function setupTest() {
  const notes = [
    {
      noteID: 'note-1',
      shortID: 'nte1',
      agentID: 'agent-1',
      isSystem: false,
      version: 2,
      editedAtMs: 1_800_000_000_000,
      isPrivate: true,
      isRetired: true,
      linkedFromCount: 1,
      title: 'Garden plan',
      tags: ['garden', 'beds'],
      isChecklist: false,
    },
    {
      noteID: 'note-2',
      shortID: 'nte2',
      agentID: 'agent-1',
      isSystem: false,
      version: 1,
      editedAtMs: 1_800_000_000_000,
      isPrivate: false,
      isRetired: false,
      linkedFromCount: 0,
      title: 'Shed plan',
      tags: [],
      isChecklist: false,
    },
  ];

  const stub = buildStubNixie({});

  stub.updateValueByInput('notebook.list', (input) => ({
    notes: notes.filter(
      (note) =>
        pickField(input, 'isPrivate') === undefined ||
        note.isPrivate === pickField(input, 'isPrivate'),
    ),
    next: null,
  }));

  return stub;
}

test('it reads both kinds of note in one page and marks only notes to self', async () => {
  const stub = setupTest();

  const page = renderWithRouter(<NotebookPage onSearch={() => {}} search={{ retired: true }} />, {
    nixie: stub.nixie,
  });

  await page.findByRole('link', { name: 'Garden plan' });

  const rows = within(page.getByRole('list', { name: 'Notes' })).getAllByRole('listitem');

  expect(rows.map((row) => within(row).getByRole('link').textContent)).toStrictEqual([
    'Garden plan',
    'Shed plan',
  ]);

  expect(rows[0]).toHaveTextContent('Note to self');
  expect(rows[0]).toHaveTextContent('Retired');
  expect(rows[1]).not.toHaveTextContent('Note to self');

  expect(
    stub.calls.filter((call) => call.operation === 'notebook.list').map((call) => call.input),
  ).toStrictEqual([{ include: 'all' }]);
});

test('it completes a tag from the current notes and removes it without losing the other filters', async () => {
  const stub = setupTest();
  const user = userEvent.setup();

  const page = renderLivePages({
    stub,
    module: buildNotebookModule({ linkedRecords: [] }),
    path: '/notebook?retired=true',
  });

  await page.findByRole('link', { name: 'Garden plan' });

  const tags = page.getByRole('combobox', { name: 'Tags' });

  await user.type(tags, 'gar{ArrowDown}{Enter}');

  const remove = await page.findByRole('button', { name: 'Remove garden' });

  expect(page.router.state.location.search).toStrictEqual({ tags: 'garden', retired: true });

  await user.click(remove);

  await waitFor(() => {
    expect(page.router.state.location.search).toStrictEqual({ retired: true });
  });

  expect(tags).toHaveFocus();
});

test.each([
  { searchedBy: 'words', isMeaningPartial: true, expected: /isn't ready/u },
  { searchedBy: 'both', isMeaningPartial: true, expected: /hasn't reached every note/u },
] as const)(
  'it shows the passage that matched, and how far the search by $searchedBy got',
  async (row) => {
    const stub = setupTest();

    stub.updateValue('notebook.find', {
      notes: [
        {
          noteID: 'note-1',
          shortID: 'nte1',
          agentID: 'agent-1',
          isSystem: false,
          version: 1,
          editedAtMs: 1_800_000_000_000,
          isPrivate: true,
          isRetired: false,
          linkedFromCount: 0,
          title: 'Garden plan',
          tags: [],
          isChecklist: false,
          match: 'Sow the beans in May.',
        },
      ],
      next: null,
      searchedBy: row.searchedBy,
      isMeaningPartial: row.isMeaningPartial,
    });

    const rendered = renderWithRouter(
      <NotebookPage onSearch={() => {}} search={{ query: 'beans' }} />,
      { nixie: stub.nixie },
    );

    await expect(rendered.findByText('Sow the beans in May.')).resolves.toBeVisible();

    expect(rendered.getByText(row.expected)).toBeVisible();
    expect(rendered.getByText(/Note to self/u)).toBeVisible();
  },
);

test('it keeps searching for notes to self when the first page has none', async () => {
  const stub = setupTest();
  const user = userEvent.setup();

  const note = {
    noteID: 'one',
    shortID: 'nte1',
    agentID: 'agent-1',
    isSystem: false,
    version: 1,
    editedAtMs: 1_800_000_000_000,
    isRetired: false,
    linkedFromCount: 0,
    tags: [],
    isChecklist: false,
    match: 'Plan the route.',
  };

  stub.updateValueByInput('notebook.find', (input) => {
    const last = pickField(input, 'after') === 20;

    return {
      notes: [
        {
          ...note,
          noteID: last ? 'two' : 'one',
          isPrivate: last,
          title: last ? 'A walk' : 'A trip',
        },
      ],
      next: last ? null : 20,
      searchedBy: 'words',
      isMeaningPartial: false,
    };
  });

  const page = renderWithRouter(
    <NotebookPage search={{ query: 'route', self: true }} onSearch={() => {}} />,
    { nixie: stub.nixie },
  );

  const next = await page.findByRole('button', { name: 'Load more' });

  expect(page.getByText('No notes to self on these pages.')).toBeVisible();
  expect(page.queryByText('A trip')).toBeNull();

  await user.click(next);
  await page.findByRole('link', { name: 'A walk' });

  expect(page.queryByText('No notes to self on these pages.')).toBeNull();

  expect(
    stub.calls.filter((call) => call.operation === 'notebook.find').map((call) => call.input),
  ).toStrictEqual([
    { query: 'route', include: 'current' },
    { query: 'route', include: 'current', after: 20 },
  ]);
});

test('it reports a word search for the excluded owner name in the default mode', async () => {
  const stub = buildStubNixie({
    'notebook.find': { notes: [], next: null, searchedBy: 'words', isMeaningPartial: false },
  });

  const rendered = renderWithRouter(
    <NotebookPage onSearch={() => {}} search={{ query: 'Robin' }} />,
    {
      nixie: stub.nixie,
    },
  );

  await rendered.findByText('No note matches.');

  expect({
    calls: stub.calls,
    wordsOnly: rendered.queryByText('This search went by words alone.')?.textContent,
    warning: rendered.queryByText(/search by meaning isn't ready/iu)?.textContent,
  }).toStrictEqual({
    calls: [{ operation: 'notebook.find', input: { query: 'Robin', include: 'current' } }],
    wordsOnly: 'This search went by words alone.',
    warning: undefined,
  });
});

test('it shows the next notes below the first ones on "Load more"', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  const note = {
    shortID: 'nte1',
    agentID: 'agent-1',
    isSystem: false,
    version: 1,
    editedAtMs: 1_800_000_000_000,
    isPrivate: false,
    isRetired: false,
    linkedFromCount: 0,
    tags: [],
    isChecklist: false,
  };

  stub.updateValueByInput('notebook.list', (input) => {
    if (pickField(input, 'isPrivate') === true) {
      return { notes: [], next: null };
    }

    return pickField(input, 'after') === 'page-2'
      ? { notes: [{ ...note, noteID: 'note-2', title: 'Shed plan' }], next: null }
      : { notes: [{ ...note, noteID: 'note-1', title: 'Garden plan' }], next: 'page-2' };
  });

  const rendered = renderWithRouter(<NotebookPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const more = await rendered.findByRole('button', { name: 'Load more' });

  await user.click(more);
  await rendered.findByRole('link', { name: 'Shed plan' });

  const list = within(rendered.getByRole('list', { name: 'Notes' }));

  expect({
    titles: list.getAllByRole('link').map((link) => link.textContent),
    more: rendered.queryByRole('button', { name: 'Load more' }),
  }).toStrictEqual({ titles: ['Garden plan', 'Shed plan'], more: null });
});

test('it keeps the notes it has when the next ones fail, and asks for those again', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  const note = {
    shortID: 'nte1',
    agentID: 'agent-1',
    isSystem: false,
    version: 1,
    editedAtMs: 1_800_000_000_000,
    isPrivate: false,
    isRetired: false,
    linkedFromCount: 0,
    tags: [],
    isChecklist: false,
  };

  stub.updateValue('notebook.list', {
    notes: [{ ...note, noteID: 'note-1', title: 'Garden plan' }],
    next: 'page-2',
  });

  const rendered = renderWithRouter(<NotebookPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const more = await rendered.findByRole('button', { name: 'Load more' });

  stub.updateResult('notebook.list', { kind: 'unreachable', operation: 'notebook.list' });

  await user.click(more);

  const alert = await rendered.findByRole('alert');

  const failed = alert.textContent;
  const kept = rendered.queryByRole('link', { name: 'Garden plan' });

  stub.updateValue('notebook.list', {
    notes: [{ ...note, noteID: 'note-2', title: 'Shed plan' }],
    next: null,
  });

  await user.click(rendered.getByRole('button', { name: 'Load more' }));
  await rendered.findByRole('link', { name: 'Shed plan' });

  expect({
    failed,
    kept: kept?.textContent,
    asked: stub.calls
      .filter((call) => call.operation === 'notebook.list')
      .map((call) => pickField(call.input, 'after')),
  }).toStrictEqual({
    failed: expect.stringMatching(/did not load/u),
    kept: 'Garden plan',
    asked: [undefined, 'page-2', 'page-2'],
  });
});

test('it searches for the words and tags you type, without the spaces around them', async () => {
  const user = userEvent.setup();
  const searches: NotebookSearch[] = [];

  const rendered = renderWithRouter(
    <NotebookPage
      onSearch={(search) => {
        searches.push(search);
      }}
      search={{}}
    />,
    { nixie: setupTest().nixie },
  );

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  await user.type(words, ' beans ');
  await user.type(rendered.getByRole('combobox', { name: 'Tags' }), ' garden, beds ');
  await user.click(rendered.getByRole('button', { name: 'Search' }));

  expect(searches).toStrictEqual([{ query: 'beans', tags: 'garden, beds' }]);
});

test.each<[string, NotebookSearch, string]>([
  ['no note', {}, 'No notes to show.'],
  ['no note that matches', { query: 'beans' }, 'No note matches.'],
])('it says so when there is %s', async (_case, search, sentence) => {
  const rendered = renderWithRouter(<NotebookPage onSearch={() => {}} search={search} />, {
    nixie: buildStubNixie({
      'notebook.list': { notes: [], next: null },
      'notebook.find': { notes: [], next: null, searchedBy: 'both', isMeaningPartial: false },
    }).nixie,
  });

  const said = await rendered.findByText(sentence);

  expect(said).toBeInTheDocument();
});

test('it says that the notes did not load, and loads them on a press', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});

  const rendered = renderWithRouter(
    <NotebookPage onSearch={() => {}} search={{ tags: 'garden' }} />,
    {
      nixie: stub.nixie,
    },
  );

  const alert = await rendered.findByRole('alert');

  const said = { alert: alert.textContent, empty: rendered.queryByText(/^No note/u) };

  stub.updateValue('notebook.list', { notes: [], next: null });

  await user.click(rendered.getByRole('button', { name: 'Try again' }));
  await rendered.findByText('No note matches.');

  expect({ ...said, after: rendered.queryByRole('alert') }).toStrictEqual({
    alert: expect.toStartWith('The notes did not load.'),
    empty: null,
    after: null,
  });
});

test('it keeps the words and tags when you include retired notes', async () => {
  const user = userEvent.setup();
  const searches: NotebookSearch[] = [];

  const rendered = renderWithRouter(
    <NotebookPage
      onSearch={(search) => {
        searches.push(search);
      }}
      search={{}}
    />,
    { nixie: setupTest().nixie },
  );

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  await user.type(words, 'beans');
  await user.type(rendered.getByRole('combobox', { name: 'Tags' }), 'garden');
  await user.click(rendered.getByRole('checkbox', { name: 'Show retired' }));

  expect(searches).toStrictEqual([{ query: 'beans', tags: 'garden', retired: true }]);
});

test('it refuses a search of more than 10 tags without sending it', async () => {
  const user = userEvent.setup();
  const searches: NotebookSearch[] = [];

  const rendered = renderWithRouter(
    <NotebookPage
      onSearch={(search) => {
        searches.push(search);
      }}
      search={{}}
    />,
    { nixie: setupTest().nixie },
  );

  const tags = await rendered.findByRole('combobox', { name: 'Tags' });

  await user.type(tags, 'a, b, c, d, e, f, g, h, i, j, k{Enter}');

  expect(rendered.getByRole('alert')).toHaveTextContent('Search by at most 10 tags.');
  expect(searches).toStrictEqual([]);
});

test('it waits for the last tag before sending a pending word search', async () => {
  const ctx = setupTest();
  const searches: NotebookSearch[] = [];

  const rendered = renderWithRouter(
    <NotebookPage
      onSearch={(search) => {
        searches.push(search);
      }}
      search={{}}
    />,
    { nixie: ctx.nixie },
  );

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  jest.useFakeTimers();

  onTestFinished(() => {
    jest.useRealTimers();
  });

  const user = userEvent.setup({ delay: null });

  await user.type(words, 'stone');

  jest.advanceTimersByTime(120);

  await user.type(rendered.getByRole('combobox', { name: 'Tags' }), 'wall');

  jest.advanceTimersByTime(100);

  const early = [...searches];

  await user.keyboard('{Enter}');

  expect({ early, searches }).toStrictEqual({
    early: [],
    searches: [{ query: 'stone', tags: 'wall' }],
  });
});

test('it keeps notes visible while waiting for matches from the first search', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const rendered = renderLivePages({
    module: buildNotebookModule({ linkedRecords: [] }),
    path: '/notebook',
    stub: ctx,
  });

  const link = await rendered.findByRole('link', { name: 'Shed plan' });

  const search = rendered.getByRole('searchbox', { name: 'Words' });
  const gate = ctx.hold('notebook.find');

  ctx.updateValue('notebook.find', {
    notes: [],
    next: null,
    searchedBy: 'words',
    isMeaningPartial: false,
  });

  await user.type(search, 'lanterns{Enter}');

  await waitFor(() => {
    expect(ctx.calls.some((call) => call.operation === 'notebook.find')).toBe(true);
  });

  expect(link).toBeVisible();
  expect(search).toHaveFocus();

  gate.resolve();

  await rendered.findByText('No note matches.');

  expect(link).not.toBeInTheDocument();
});

test.each([
  { filter: 'Show retired', empty: 'No notes to show.' },
  { filter: 'Notes to self', empty: 'No notes to show.' },
])('it keeps the notes on screen until "$filter" has its answer', async (row) => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const rendered = renderLivePages({
    module: buildNotebookModule({ linkedRecords: [] }),
    path: '/notebook',
    stub: ctx,
  });

  const link = await rendered.findByRole('link', { name: 'Shed plan' });

  const gate = ctx.hold('notebook.list');

  ctx.updateValue('notebook.list', { notes: [], next: null });

  await user.click(rendered.getByRole('checkbox', { name: row.filter }));

  await waitFor(() => {
    expect(ctx.calls.filter((call) => call.operation === 'notebook.list')).toHaveLength(2);
  });

  expect(link).toBeVisible();
  expect(rendered.queryByText(row.empty)).toBeNull();

  gate.resolve();

  await rendered.findByText(row.empty);

  expect(link).not.toBeInTheDocument();
});

test('it keeps the last notes when a new search fails', async () => {
  const stub = setupTest();
  const user = userEvent.setup();

  const page = renderLivePages({
    stub,
    module: buildNotebookModule({ linkedRecords: [] }),
    path: '/notebook',
  });

  const note = await page.findByRole('link', { name: 'Shed plan' });

  stub.updateResult('notebook.find', { kind: 'unreachable', operation: 'notebook.find' });

  await user.type(page.getByRole('searchbox', { name: 'Words' }), 'beans{Enter}');

  const alert = await page.findByRole('alert');

  expect(alert).toHaveTextContent('The notes did not load. These are still the earlier results.');
  expect(note).toBeVisible();
});

test('it says that the notes are from an earlier filter when the notes to self do not load', async () => {
  const stub = setupTest();
  const user = userEvent.setup();

  const page = renderLivePages({
    stub,
    module: buildNotebookModule({ linkedRecords: [] }),
    path: '/notebook',
  });

  const note = await page.findByRole('link', { name: 'Shed plan' });

  stub.updateResult('notebook.list', { kind: 'unreachable', operation: 'notebook.list' });

  await user.click(page.getByRole('checkbox', { name: 'Notes to self' }));

  const alert = await page.findByRole('alert');

  expect(alert).toHaveTextContent('The notes did not load. These are still the earlier results.');
  expect(note).toBeVisible();
});

test('it keeps the notes on screen while it looks for a tag', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const rendered = renderLivePages({
    module: buildNotebookModule({ linkedRecords: [] }),
    path: '/notebook',
    stub: ctx,
  });

  const link = await rendered.findByRole('link', { name: 'Shed plan' });

  const gate = ctx.hold('notebook.list');

  ctx.updateValue('notebook.list', { notes: [], next: null });

  await user.type(rendered.getByRole('combobox', { name: 'Tags' }), 'garden{Enter}');
  await rendered.findByRole('button', { name: 'Remove garden' });

  expect(link).toBeVisible();

  gate.resolve();

  await rendered.findByText('No note matches.');

  expect(link).not.toBeInTheDocument();
});
