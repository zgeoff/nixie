import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { MemoryNotice } from './memory-notice.tsx';
import { buildMockMemoryNotice } from './test-utils/build-mock-memory-notice.ts';
import { buildMockMovedNotice } from './test-utils/build-mock-moved-notice.ts';

test('it identifies the change on the keyboard toggle and closes it without losing focus', async () => {
  const user = userEvent.setup();

  const rendered = renderWithRouter(<MemoryNotice notices={[buildMockMemoryNotice()]} />, {
    nixie: buildStubNixie({}).nixie,
  });

  const toggle = await rendered.findByRole('button', { name: 'View', expanded: false });

  await user.tab();
  await user.keyboard('{Enter}');

  rendered.getByRole('button', { name: 'Hide', expanded: true });

  await user.keyboard(' ');

  expect(toggle).toHaveAccessibleDescription('Remembered 1 fact');
  expect(toggle).toHaveFocus();
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(rendered.queryByRole('list', { name: 'Memory changes' })).toBeNull();
});

test('it shows a move of many facts, with no undo', async () => {
  const user = userEvent.setup();

  const rendered = renderWithRouter(<MemoryNotice notices={[buildMockMovedNotice()]} />, {
    nixie: buildStubNixie({}).nixie,
  });

  const view = await rendered.findByRole('button', { name: 'View' });

  await user.click(view);

  const changes = rendered.getByRole('list', { name: 'Memory changes' });

  expect(changes).toHaveTextContent(/15.*Places.*Town/u);
  expect(rendered.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
});

test.each([
  ['Undo', 'memory.undo', { notice: 'notice-2' }],
  ['Retire', 'memory.retire', { itemID: 'item-2', version: 4 }],
])('it changes the one item whose %s you press', async (name, operation, input) => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});

  const rendered = renderWithRouter(
    <MemoryNotice
      notices={[
        buildMockMemoryNotice(),
        buildMockMemoryNotice({
          noticeID: 'notice-2',
          itemID: 'item-2',
          shortID: 'm2',
          version: 4,
        }),
      ]}
    />,
    { nixie: stub.nixie },
  );

  const view = await rendered.findByRole('button', { name: 'View' });

  await user.click(view);

  const second = rendered.getByRole('listitem', { name: 'm2' });

  await user.click(within(second).getByRole('button', { name }));

  await waitFor(() => {
    expect(stub.calls).toStrictEqual([{ operation, input, clientActionID: expect.any(String) }]);
  });
});

test('it says what became of each item since, and leaves only the open ones to change', async () => {
  const user = userEvent.setup();

  const rendered = renderWithRouter(
    <MemoryNotice
      notices={[
        buildMockMemoryNotice(),
        buildMockMemoryNotice({ noticeID: 'notice-2', shortID: 'm2', undo: 'undone' }),
        buildMockMemoryNotice({ noticeID: 'notice-3', shortID: 'm3', undo: 'changed-since' }),
        buildMockMemoryNotice({ noticeID: 'notice-4', shortID: 'm4', text: null }),
      ]}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  const view = await rendered.findByRole('button', { name: 'View' });

  await user.click(view);

  const changes = rendered.getByRole('list', { name: 'Memory changes' });

  expect(
    within(changes)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual([
    'The spare key is under the blue potUndoRetireOpen in memory',
    'The spare key is under the blue potUndoneOpen in memory',
    'The spare key is under the blue potChanged sinceOpen in memory',
    'Forgotten',
  ]);
});

test('it shows when an item ends, and links to it on the memory page', async () => {
  const user = userEvent.setup();

  const untilMs = new Date(2027, 4, 8, 9, 30).getTime();

  const rendered = renderWithRouter(
    <MemoryNotice notices={[buildMockMemoryNotice({ untilMs })]} />,
    {
      nixie: buildStubNixie({}).nixie,
    },
  );

  const view = await rendered.findByRole('button', { name: 'View' });

  await user.click(view);

  const day = new Date(untilMs).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  expect(rendered.getByText(/^True until/u)).toHaveTextContent(`True until ${day}`);

  expect(rendered.getByRole('link', { name: 'Open in memory' })).toHaveAttribute(
    'href',
    '/memory?item=item-1',
  );
});

test('it says why an undo changed nothing', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    {},
    {
      'memory.undo': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'stale', message: 'The item changed.' },
      },
    },
  );

  const rendered = renderWithRouter(<MemoryNotice notices={[buildMockMemoryNotice()]} />, {
    nixie: stub.nixie,
  });

  const view = await rendered.findByRole('button', { name: 'View' });

  await user.click(view);
  await user.click(rendered.getByRole('button', { name: 'Undo' }));

  await waitFor(() => {
    expect(rendered.getByRole('alert').textContent).toBe(
      'Nothing changed: this item changed after the notice.',
    );
  });
});
