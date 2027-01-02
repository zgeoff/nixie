import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { NotebookCheckPage } from './notebook-check-page.tsx';

test('it lists each broken link with the note it starts from', async () => {
  const stub = buildStubNixie({
    'notebook.list-broken-links': {
      links: [
        {
          type: 'cites',
          item: 2,
          reason: 'the frost dates',
          fromNoteID: 'note-1',
          title: 'Garden plan',
          editedAtMs: 0,
          isPrivate: true,
          to: { type: 'memory.item', id: 'memory-1' },
        },
      ],
      total: 60,
    },
  });

  const rendered = renderWithRouter(
    <NotebookCheckPage linkedRecords={[{ type: 'memory.item', words: 'a memory' }]} />,
    { nixie: stub.nixie },
  );

  const row = await rendered.findByRole('listitem');

  expect({
    row: row.textContent,
    note: rendered.getByRole('link', { name: 'Garden plan' }).getAttribute('href'),
    asked: stub.calls[0]?.input,
  }).toStrictEqual({
    row: "Garden planThe assistant's own notes · Item 2 · links to a memory that is gone · the frost dates",
    note: '/notebook/note-1',
    asked: {},
  });

  expect(rendered.getByText('These are 1 of 60 broken links.')).toBeVisible();
});

test('it retries a failed check from the same page', async () => {
  const user = userEvent.setup();
  const ctx = buildStubNixie({});
  const rendered = renderWithRouter(<NotebookCheckPage linkedRecords={[]} />, { nixie: ctx.nixie });

  await rendered.findByRole('alert');

  ctx.updateValue('notebook.list-broken-links', { links: [], total: 0 });

  await user.click(rendered.getByRole('button', { name: 'Check again' }));

  const message = await rendered.findByText('No link is broken.');

  expect(message).toBeVisible();
});
