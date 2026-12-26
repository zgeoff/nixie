import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { buildNotebookModule } from './build-notebook-module.tsx';
import { NotePage } from './note-page.tsx';
import { buildMockReadNote } from './test-utils/build-mock-read-note.ts';

function setupTest() {
  return buildStubNixie({
    'kernel.actors': [{ id: 'actor-nixie', label: 'nixie', role: 'assistant' }],
    'notebook.read': buildMockReadNote(),
    'notebook.versions': {
      kind: 'versions',
      noteID: 'note-1',
      isPrivate: false,
      versions: [
        {
          version: 1,
          atMs: 1_800_000_000_000,
          actorID: 'actor-nixie',
          writer: 'the conversation',
          model: 'garden-model',
          characters: 25,
        },
      ],
      next: null,
    },
    'notebook.list-linking': { notes: [] },
  });
}

test('it groups the links by type, with each reason, item and record that is gone', async () => {
  const stub = setupTest();

  stub.updateValue(
    'notebook.read',
    buildMockReadNote({
      links: [
        {
          type: 'cites',
          item: 2,
          reason: 'the size',
          to: { type: 'notebook.note', id: 'note-2' },
          title: 'Shed plan',
          isGone: false,
          isPrivate: false,
        },
        {
          type: 'related',
          item: null,
          reason: null,
          to: { type: 'threads.message', id: 'message-1' },
          title: 'you, 3 May 2031 14:02: "Where is the key?"',
          isGone: false,
          isPrivate: false,
        },
        {
          type: 'related',
          item: null,
          reason: null,
          isReasonDamaged: true,
          to: { type: 'memory.item', id: 'memory-1' },
          title: null,
          isGone: true,
          isPrivate: false,
        },
      ],
      linkedFrom: [
        {
          type: 'part-of',
          item: null,
          reason: null,
          isReasonHidden: true,
          fromNoteID: 'note-3',
          title: 'Garden plan',
          isPrivate: false,
        },
      ],
    }),
  );

  const rendered = renderWithRouter(
    <NotePage
      linkedRecords={[{ type: 'memory.item', words: 'a memory', to: '/memory' }]}
      noteID="note-1"
      onShowPrivate={() => {}}
      search={{}}
    />,
    { nixie: stub.nixie },
  );

  const cites = await rendered.findByRole('list', { name: 'Cites' });

  const related = rendered.getByRole('list', { name: 'Related to' });
  const linkedFrom = rendered.getByRole('region', { name: 'Linked from' });

  expect({
    cites: within(cites)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
    target: within(cites).getByRole('link').getAttribute('href'),
    related: within(related)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
    linkedFrom: within(linkedFrom).getByRole('listitem').textContent,
  }).toStrictEqual({
    cites: ['Item 2 · Shed plan — the size'],
    target: '/notebook/note-2',
    related: [
      'you, 3 May 2031 14:02: "Where is the key?"',
      "Gone (a memory) — its reason can't be read",
    ],
    linkedFrom: 'Garden plan · Part of this — turn on “Show private” to read its reason',
  });
});

test('it opens a linked record from its title when the record has a page, and shows any other as text', async () => {
  const stub = setupTest();

  stub.updateValue(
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
        {
          type: 'related',
          item: null,
          reason: null,
          to: { type: 'moments.moment', id: 'moment-1' },
          title: 'The first tomato',
          isGone: false,
          isPrivate: false,
        },
      ],
    }),
  );

  const rendered = renderWithRouter(
    <NotePage
      linkedRecords={[
        {
          type: 'memory.item',
          words: 'a memory',
          to: '/memory',
          buildSearch: (id) => ({ item: id }),
        },
        { type: 'moments.moment', words: 'a moment' },
      ]}
      noteID="note-1"
      onShowPrivate={() => {}}
      search={{}}
    />,
    { nixie: stub.nixie },
  );

  const related = await rendered.findByRole('list', { name: 'Related to' });

  expect({
    items: within(related)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
    pages: within(related)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]),
  }).toStrictEqual({
    items: ['The frost comes in October', 'The first tomato'],
    pages: [['The frost comes in October', '/memory?item=memory-1']],
  });
});

test('it calls a linked note with no title "A note"', async () => {
  const stub = setupTest();

  stub.updateValue(
    'notebook.read',
    buildMockReadNote({
      links: [
        {
          type: 'cites',
          item: null,
          reason: null,
          to: { type: 'notebook.note', id: 'note-2' },
          title: null,
          isGone: false,
          isPrivate: false,
        },
      ],
      linkedFrom: [
        {
          type: 'part-of',
          item: null,
          reason: null,
          fromNoteID: 'note-3',
          title: null,
          isPrivate: false,
        },
      ],
    }),
  );

  const rendered = renderWithRouter(
    <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />,
    { nixie: stub.nixie },
  );

  const links = await rendered.findAllByRole('link', { name: 'A note' });

  expect(links.map((link) => link.getAttribute('href'))).toStrictEqual([
    '/notebook/note-2',
    '/notebook/note-3',
  ]);
});

test('it lists each version with its writer, model and length, at an address of its own', async () => {
  const rendered = renderWithRouter(
    <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />,
    { nixie: setupTest().nixie },
  );

  const version = await rendered.findByRole('link', { name: 'Version 1' });

  await rendered.findByText(/nixie · from the conversation · garden-model · 25 characters/u);

  expect(version).toHaveAttribute('href', '/notebook/note-1?version=1');
});

test('it shows the older versions below the newer ones on "Load older versions"', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  const version = {
    atMs: 1_800_000_000_000,
    actorID: 'actor-nixie',
    writer: null,
    model: null,
    characters: 25,
  };

  stub.updateValueByInput('notebook.versions', (input) => ({
    kind: 'versions',
    noteID: 'note-1',
    isPrivate: false,
    ...(pickField(input, 'after') === 2
      ? { versions: [{ ...version, version: 1 }], next: null }
      : { versions: [{ ...version, version: 2 }], next: 2 }),
  }));

  const rendered = renderWithRouter(
    <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />,
    { nixie: stub.nixie },
  );

  const older = await rendered.findByRole('button', { name: 'Load older versions' });

  await user.click(older);
  await rendered.findByRole('link', { name: 'Version 1' });

  const history = within(rendered.getByRole('region', { name: 'History' }));

  expect({
    versions: history.getAllByRole('link').map((link) => link.textContent),
    older: rendered.queryByRole('button', { name: 'Load older versions' }),
  }).toStrictEqual({ versions: ['Version 2', 'Version 1'], older: null });
});

test('it takes a note off the page at once when "Load older versions" finds it forgotten', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  stub.updateValue('notebook.versions', {
    kind: 'versions',
    noteID: 'note-1',
    isPrivate: false,
    versions: [
      {
        version: 2,
        atMs: 1_800_000_000_000,
        actorID: 'actor-nixie',
        writer: null,
        model: null,
        characters: 25,
      },
    ],
    next: 2,
  });

  const rendered = renderWithRouter(
    <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />,
    { nixie: stub.nixie },
  );

  const older = await rendered.findByRole('button', { name: 'Load older versions' });

  stub.updateResult('notebook.versions', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
    sentence: 'There is no note with that ID.',
  });

  // the page reads the note again, and that answer never comes
  stub.hold('notebook.read');

  await user.click(older);

  await expect(rendered.findByText('Loading the note…')).resolves.toBeVisible();

  expect(rendered.queryByText(/blue pot|Spare key/u)).toBeNull();
});

test('it keeps what it read of the other notes when "Load older versions" finds a note forgotten', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const otherKey = [...buildOperationKey('notebook.read'), { noteID: 'note-2' }];

  queryClient.setQueryData(otherKey, 'the other note');

  stub.updateValue('notebook.versions', {
    kind: 'versions',
    noteID: 'note-1',
    isPrivate: false,
    versions: [
      {
        version: 2,
        atMs: 1_800_000_000_000,
        actorID: 'actor-nixie',
        writer: null,
        model: null,
        characters: 25,
      },
    ],
    next: 2,
  });

  const rendered = renderWithRouter(
    <QueryClientProvider client={queryClient}>
      <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  const older = await rendered.findByRole('button', { name: 'Load older versions' });

  stub.updateResult('notebook.versions', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
    sentence: 'There is no note with that ID.',
  });

  stub.hold('notebook.read');

  await user.click(older);
  await rendered.findByText('Loading the note…');

  expect(queryClient.getQueryData<string>(otherKey)).toBe('the other note');
});

test('it says that a note is retired, its tags, and when nixie last read it', async () => {
  const stub = setupTest();

  stub.updateValue(
    'notebook.read',
    buildMockReadNote({
      isRetired: true,
      tags: ['keys', 'garden'],
      readAtMs: new Date(2026, 4, 3, 12).getTime(),
    }),
  );

  const rendered = renderWithRouter(
    <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />,
    { nixie: stub.nixie },
  );

  const note = await rendered.findByRole('article', { name: 'Spare key' });

  const facts = [...note.querySelectorAll('p')].slice(0, 3).map((line) => line.textContent);

  expect(facts).toStrictEqual([
    expect.toStartWith('Version 1 of 1 · Retired · nte1 · edited '),
    'Tags: keys, garden',
    expect.stringMatching(/^nixie last read it .*2026/u),
  ]);
});

test('it reads the checked items of a checklist once you ask for them', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  stub.updateValue(
    'notebook.read',
    buildMockReadNote({ isChecklist: true, checkedCount: 1, body: '- [ ] 2. Sand the frame' }),
  );

  const rendered = renderWithRouter(
    <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />,
    { nixie: stub.nixie },
  );

  const show = await rendered.findByRole('checkbox', { name: 'Show checked' });

  stub.updateValue(
    'notebook.read',
    buildMockReadNote({
      isChecklist: true,
      checkedCount: 1,
      body: '- [x] 1. Cut the wood\n- [ ] 2. Sand the frame',
    }),
  );

  await user.click(show);

  await expect(rendered.findByText(/Cut the wood/u)).resolves.toBeVisible();

  expect(stub.calls.findLast((call) => call.operation === 'notebook.read')?.input).toStrictEqual({
    noteID: 'note-1',
    version: 1,
    part: 'all',
    includeChecked: true,
  });
});

test('it says only that a private note is private until you turn on "Show private"', async () => {
  const user = userEvent.setup();
  const stub = setupTest();
  const asked: string[] = [];

  stub.updateValue('notebook.read', { kind: 'private', noteID: 'note-1' });

  const rendered = renderWithRouter(
    <NotePage
      linkedRecords={[]}
      noteID="note-1"
      onShowPrivate={() => {
        asked.push('private');
      }}
      search={{}}
    />,
    { nixie: stub.nixie },
  );

  await rendered.findByRole('heading', { name: 'This note is private' });

  const shown = rendered.getByRole('main').textContent;

  await user.click(rendered.getByRole('button', { name: 'Show private' }));

  expect({
    shown,
    asked,
    operations: [...new Set(stub.calls.map((call) => call.operation))],
  }).toStrictEqual({
    shown: 'NotebookThis note is privateShow privateForget this note',
    asked: ['private'],
    operations: ['notebook.read'],
  });
});

test('it forgets a private note you have not opened, with no title and no count', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  stub.updateValue('notebook.read', { kind: 'private', noteID: 'note-1' });
  stub.updateValue('notebook.forget', { kind: 'forgotten' });

  const rendered = renderWithRouter(
    <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />,
    { nixie: stub.nixie },
  );

  const ask = await rendered.findByRole('button', { name: 'Forget this note' });

  await user.click(ask);

  const question = rendered.getByRole('group', { name: 'Forget this note' });

  await waitFor(() => {
    expect(within(question).getByRole('button', { name: 'Forget for good' })).toBeEnabled();
  });

  const asked = question.textContent;

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await expect(rendered.findByRole('status')).resolves.toHaveTextContent('The note is forgotten.');

  expect(asked).toStartWith('Forget this note for good? It goes with all its versions and links.');

  expect(stub.calls.find((call) => call.operation === 'notebook.forget')?.input).toStrictEqual({
    noteID: 'note-1',
  });
});

test('it keeps the text and the history of a private note closed until you press Open', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  stub.updateValue(
    'notebook.read',
    buildMockReadNote({
      isPrivate: true,
      version: 2,
      newestVersion: 2,
      versionCount: 2,
      body: null,
    }),
  );

  stub.updateValue('notebook.open-private', {
    kind: 'opened',
    body: 'It is under the red pot.',
    openItems: null,
    previousBody: 'It is under the blue pot.',
    openedBeforeAtMs: null,
  });

  const rendered = renderWithRouter(
    <NotePage
      linkedRecords={[]}
      noteID="note-1"
      onShowPrivate={() => {}}
      search={{ private: true }}
    />,
    { nixie: stub.nixie },
  );

  const open = await rendered.findByRole('button', { name: 'Open' });

  const before = {
    text: rendered.queryByText(/under the/u),
    history: rendered.queryByRole('region', { name: 'History' }),
    operations: stub.calls.map((call) => call.operation).filter((name) => name !== 'kernel.actors'),
  };

  await user.click(open);

  const changes = await rendered.findByRole('region', { name: 'Changes since the version before' });

  await rendered.findByRole('link', { name: 'Version 1' });

  expect({
    before,
    removed: within(changes).getByRole('deletion').textContent,
    added: within(changes).getByRole('insertion').textContent,
    opened: stub.calls.find((call) => call.operation === 'notebook.open-private')?.input,
  }).toStrictEqual({
    before: { text: null, history: null, operations: ['notebook.read'] },
    removed: 'blue',
    added: 'red',
    opened: { noteID: 'note-1', version: 2 },
  });
});

test('it asks what a forget takes, then forgets the version you were asked about', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  stub.updateValue(
    'notebook.read',
    buildMockReadNote({ newestVersion: 3, versionCount: 3, version: 1, linkCount: 1 }),
  );

  stub.updateValue('notebook.forget', { kind: 'forgotten', mayLeaveQuotes: true });

  const rendered = renderWithRouter(
    <NotePage
      linkedRecords={[]}
      noteID="note-1"
      onShowPrivate={() => {}}
      search={{ version: 1 }}
    />,
    { nixie: stub.nixie },
  );

  const ask = await rendered.findByRole('button', { name: 'Forget this note' });

  await user.click(ask);

  const question = rendered.getByRole('group', { name: 'Forget this note' });
  const forget = within(question).getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  const asked = question.textContent;

  await user.click(forget);

  const status = await rendered.findByRole('status');

  expect({
    asked,
    status: status.textContent,
    forgot: stub.calls.find((call) => call.operation === 'notebook.forget')?.input,
  }).toStrictEqual({
    asked:
      "Forget “Spare key” for good? It goes with its 3 versions and its 1 link. You are looking at version 1, and every version goes. Other text that repeats it stays, such as replies, memories, notes and summaries. The model provider keeps anything nixie already sent it. Backups you've already made keep it until you delete them.Forget for goodKeep",
    status:
      'The note is forgotten. One of its records was damaged, so a message that quotes it may stay.',
    forgot: { noteID: 'note-1', version: 3 },
  });
});

test('it keeps the words of a forgotten note away when a later read of it fails', async () => {
  const stub = setupTest();

  const rendered = renderLivePages({
    stub,
    module: buildNotebookModule({ linkedRecords: [] }),
    path: '/notebook/note-1',
  });

  await rendered.findByRole('heading', { name: 'Spare key' });

  stub.updateResult('notebook.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  await rendered.readAgainAfterErase('notebook.read');
  await rendered.findByText('No note has this ID. It may be forgotten.');

  stub.updateResult('notebook.read', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  // the page has drawn the end of the first read by the time the second one starts
  await rendered.readAgainAfterErase('notebook.read');
  await rendered.readAgainAfterErase('notebook.read');

  expect(rendered.getByRole('main').textContent).toBe(
    'NotebookNo note has this ID. It may be forgotten.',
  );
});

test('it keeps the buttons of the next note on after one was forgotten while the page was hidden', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  stub.updateValue('notebook.read', buildMockReadNote({ isChecklist: true, checkedCount: 1 }));

  const rendered = renderLivePages({
    stub,
    module: buildNotebookModule({ linkedRecords: [] }),
    path: '/notebook/note-1',
  });

  const checked = await rendered.findByRole('checkbox');

  await user.click(checked);

  // the text with its checked items is a read of its own
  await waitFor(() => {
    expect(stub.calls).toContainEqual({
      operation: 'notebook.read',
      input: { noteID: 'note-1', version: 1, part: 'all', includeChecked: true },
    });
  });

  rendered.page.hide();

  stub.updateResult('notebook.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  rendered.page.show();

  await rendered.openStream(2);
  await rendered.findByText('No note has this ID. It may be forgotten.');

  stub.updateValue('notebook.read', buildMockReadNote({ noteID: 'note-2', title: 'Shed plan' }));

  await rendered.router.navigate({ to: '/notebook/note-2' });
  await rendered.findByRole('heading', { name: 'Shed plan' });

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Forget this note' })).toBeEnabled();
  });
});

test('it shows none of the words of a note forgotten in another tab when you go back to it', async () => {
  const stub = setupTest();

  const rendered = renderLivePages({
    stub,
    module: buildNotebookModule({ linkedRecords: [] }),
    path: '/notebook/note-1',
  });

  await rendered.findByRole('heading', { name: 'Spare key' });

  stub.updateValue('notebook.read', buildMockReadNote({ noteID: 'note-2', title: 'Shed plan' }));

  await rendered.router.navigate({ to: '/notebook/note-2' });
  await rendered.findByRole('heading', { name: 'Shed plan' });
  await rendered.readAgainAfterErase('notebook.read');

  // nixie has not answered yet when the page draws again
  stub.hold('notebook.read');

  await rendered.router.navigate({ to: '/notebook/note-1' });

  await waitFor(() => {
    expect(rendered.getByRole('main').textContent).toBe('NotebookLoading the note…');
  });
});

test("it shows each module's line once a note is forgotten, and not before", async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  stub.updateValue('notebook.forget', { kind: 'forgotten' });

  const rendered = renderWithRouter(
    <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />,
    {
      nixie: stub.nixie,
      modules: [{ name: 'shed', AfterForget: () => <p>The shed keeps a copy for a week.</p> }],
    },
  );

  const ask = await rendered.findByRole('button', { name: 'Forget this note' });

  await user.click(ask);

  const forget = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  const early = rendered.queryByText('The shed keeps a copy for a week.');

  await user.click(forget);

  const line = await rendered.findByText('The shed keeps a copy for a week.');

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it asks you to read a note again when it changed after you pressed Forget', async () => {
  const user = userEvent.setup();
  const stub = setupTest();

  stub.updateResult('notebook.forget', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale', version: 2 },
    sentence: 'The note is at version 2 now, so nothing was forgotten.',
  });

  const rendered = renderWithRouter(
    <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />,
    { nixie: stub.nixie },
  );

  const ask = await rendered.findByRole('button', { name: 'Forget this note' });

  await user.click(ask);

  const forget = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  stub.updateValue(
    'notebook.read',
    buildMockReadNote({ version: 2, newestVersion: 2, versionCount: 2 }),
  );

  await user.click(forget);
  await rendered.findByText(/The note changed since you pressed Forget/u);

  expect(rendered.queryByRole('button', { name: 'Forget for good' })).toBeNull();
});

test('it takes a note off the page once a later read finds it forgotten', async () => {
  const user = userEvent.setup();
  const stub = setupTest();
  const gone = { kind: 'not-found' };

  const rendered = renderWithRouter(
    <NotePage linkedRecords={[]} noteID="note-1" onShowPrivate={() => {}} search={{}} />,
    { nixie: stub.nixie },
  );

  const ask = await rendered.findByRole('button', { name: 'Forget this note' });

  await user.click(ask);

  const forget = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  const refused = {
    kind: 'refused',
    actionID: 'action-1',
    refusal: gone,
    sentence: 'There is no note with that ID.',
  } as const;

  stub.updateResult('notebook.forget', refused);
  stub.updateResult('notebook.read', refused);

  await user.click(forget);
  await rendered.findByText('No note has this ID. It may be forgotten.');

  expect(rendered.queryByText(/blue pot|Spare key/u)).toBeNull();
});
