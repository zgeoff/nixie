import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { NotebookPage } from './notebook-page.tsx';
import type { NotebookSearch } from './types.ts';

function setupTest() {
  return buildStubNixie({
    'notebook.list': {
      notes: [
        {
          kind: 'note',
          noteID: 'note-1',
          shortID: 'nte1',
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
          kind: 'damaged',
          noteID: 'note-2',
          shortID: 'nte2',
          version: 1,
          editedAtMs: 1_800_000_000_000,
          isPrivate: false,
          isRetired: false,
          linkedFromCount: 0,
        },
      ],
      next: null,
    },
  });
}

test('it shows what each note is, and a damaged one beside the others', async () => {
  const rendered = renderWithRouter(
    <NotebookPage onSearch={() => {}} search={{ private: true, retired: true }} />,
    { nixie: setupTest().nixie },
  );

  await rendered.findByRole('link', { name: 'Garden plan' });

  const rows = rendered.getAllByRole('listitem').map((row) => row.textContent);

  expect(rows).toStrictEqual([
    expect.stringMatching(
      /^Garden planPrivate · Retired · Tags: garden, beds · 1 note links here · edited /u,
    ),
    expect.stringMatching(/^A note that can't be read0 notes link here · edited /u),
  ]);
});

test.each([
  { searchedBy: 'words', isMeaningPartial: false, expected: /isn't ready/u },
  { searchedBy: 'both', isMeaningPartial: true, expected: /hasn't reached every note/u },
] as const)(
  'it shows the passage that matched, and how far the search by $searchedBy got',
  async (row) => {
    const stub = setupTest();

    stub.updateValue('notebook.find', {
      notes: [
        {
          kind: 'note',
          noteID: 'note-1',
          shortID: 'nte1',
          version: 1,
          editedAtMs: 1_800_000_000_000,
          isPrivate: false,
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
  },
);

test('it keeps the words, the tags and the other switch when you turn on a switch', async () => {
  const user = userEvent.setup();
  const searches: NotebookSearch[] = [];

  const rendered = renderWithRouter(
    <NotebookPage
      onSearch={(search) => {
        searches.push(search);
      }}
      search={{ retired: true }}
    />,
    { nixie: setupTest().nixie },
  );

  const words = await rendered.findByRole('textbox', { name: 'Words' });

  await user.type(words, 'beans');
  await user.type(rendered.getByRole('textbox', { name: 'Tags' }), 'garden');
  await user.click(rendered.getByRole('checkbox', { name: 'Show private' }));

  expect(searches).toStrictEqual([
    { query: 'beans', tags: 'garden', retired: true, private: true },
  ]);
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

  const tags = await rendered.findByRole('textbox', { name: 'Tags' });

  await user.type(tags, 'a, b, c, d, e, f, g, h, i, j, k{Enter}');

  expect(rendered.getByRole('alert')).toHaveTextContent('Search by at most 10 tags.');
  expect(searches).toStrictEqual([]);
});
