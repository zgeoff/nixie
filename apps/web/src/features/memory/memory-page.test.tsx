import { expect, onTestFinished, test } from 'bun:test';
import { focusManager } from '@tanstack/react-query';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubLock } from '../../system/test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { MemoryPage } from './memory-page.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test('it opens with the pinned items, how full their space is, and the topics', async () => {
  const stub = buildStubNixie({
    'memory.list': {
      items: [{ kind: 'item', item: buildMockMemoryItem({ isPinned: true }) }],
      total: 1,
      after: null,
      core: { items: 1, tokens: 12, budgetTokens: 2000 },
    },
    'memory.recall': {
      kind: 'topics',
      topics: [{ topic: 'Garden', subject: 'owner', count: 4 }],
      total: 1,
      after: null,
    },
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const topic = await rendered.findByRole('link', { name: 'Garden' });
  const pinned = await rendered.findByRole('list', { name: 'Pinned' });

  expect({
    topic: topic.closest('li')?.textContent,
    pinned: within(pinned).getByRole('link').textContent,
    space: rendered.getByRole('meter').closest('p')?.textContent.trim(),
  }).toStrictEqual({ topic: 'Garden 4', pinned: 'fern watering', space: '12 of 2000 tokens used' });
});

test('it shows more pinned items than one page holds', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
  });

  const core = { items: 2, tokens: 12, budgetTokens: 2000 };

  stub.updateValueByInput('memory.list', (input) => {
    if (pickField(input, 'state') !== 'pinned') {
      return { items: [], total: 0, after: null, core };
    }

    const isFirst = pickField(input, 'after') === undefined;
    const gist = isFirst ? 'fern watering' : 'kettle line';
    const item = buildMockMemoryItem({ itemID: gist, gist, isPinned: true });

    return { items: [{ kind: 'item', item }], total: 2, after: isFirst ? 'page-2' : null, core };
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const more = await rendered.findByRole('button', { name: 'Show more' });

  await user.click(more);

  const second = await rendered.findByRole('link', { name: 'kettle line' });

  const pinned = rendered.getByRole('list', { name: 'Pinned' });

  expect(pinned.contains(second)).toBe(true);
  expect(within(pinned).getAllByRole('link')).toHaveLength(2);
});

test('it moves the items you tick in one action', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'topic',
      lines: ['item-1', 'item-2', 'item-3'].map((itemID, index) => ({
        itemID,
        shortID: `m-${String(index + 1)}`,
        gist: `bean row ${String(index + 1)}`,
        topic: 'Garden',
        subject: 'owner',
        isPinned: false,
        version: 1,
      })),
      total: 3,
      after: null,
    },
    'memory.move-topic': { kind: 'moved', active: 2, retired: 0 },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const first = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(first);
  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-3' }));
  await user.click(rendered.getByRole('button', { name: 'Move' }));
  await user.type(rendered.getByRole('textbox', { name: 'New topic' }), 'Garden/Beans');
  await user.click(rendered.getByRole('button', { name: 'Move them' }));

  await waitFor(() => {
    expect(
      stub.calls.filter((call) => call.operation === 'memory.move-topic').map((call) => call.input),
    ).toStrictEqual([
      { items: ['item-1', 'item-3'], to: { topic: 'Garden/Beans', subject: 'owner' } },
    ]);
  });
});

test('it forgets everything only on a second press, which says how many items go', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.list': {
      items: [],
      total: 7,
      after: null,
      core: { items: 1, tokens: 12, budgetTokens: 2000 },
    },
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
    'memory.forget': { kind: 'forgotten', itemIDs: ['item-1', 'item-2'] },
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const ask = await rendered.findByRole('button', { name: 'Forget everything' });

  await user.click(ask);

  await rendered.findByText(
    'Forget everything in memory? 14 items will go, with every version. Only a backup can bring them back. Copies in messages, replies, notes and summaries stay. The model provider keeps anything nixie already sent it.',
  );

  const before = stub.calls.filter((call) => call.operation === 'memory.forget').length;

  await user.click(rendered.getByRole('button', { name: 'Forget everything for good' }));

  const status = await rendered.findByText('nixie forgot 2 items.');

  expect({
    before,
    status: status.textContent,
    after: stub.calls
      .filter((call) => call.operation === 'memory.forget')
      .map((call) => call.input),
  }).toStrictEqual({ before: 0, status: 'nixie forgot 2 items.', after: [{ all: true }] });
});

test("it shows each module's line after you forget everything", async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.list': {
      items: [],
      total: 1,
      after: null,
      core: { items: 0, tokens: 0, budgetTokens: 2000 },
    },
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
    'memory.forget': { kind: 'forgotten', itemIDs: ['item-1'] },
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
    modules: [{ name: 'shed', AfterForget: () => <p>The shed keeps a copy for a week.</p> }],
  });

  const ask = await rendered.findByRole('button', { name: 'Forget everything' });

  await user.click(ask);
  await rendered.findByText(/^Forget everything in memory\?/u);

  const early = rendered.queryByText('The shed keeps a copy for a week.');

  await user.click(rendered.getByRole('button', { name: 'Forget everything for good' }));

  const shown = await rendered.findByText('The shed keeps a copy for a week.');

  expect(early).toBeNull();
  expect(shown).toBeInTheDocument();
});

test("it shows each module's line after you forget the items you ticked", async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'topic',
      lines: [
        {
          itemID: 'item-1',
          shortID: 'm-1',
          gist: 'bean row',
          topic: 'Garden',
          subject: 'owner',
          isPinned: false,
          version: 1,
        },
      ],
      total: 1,
      after: null,
    },
    'memory.forget': { kind: 'forgotten', itemIDs: ['item-1'] },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    {
      nixie: stub.nixie,
      modules: [{ name: 'shed', AfterForget: () => <p>The shed keeps a copy for a week.</p> }],
    },
  );

  const box = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(box);

  await user.click(
    within(rendered.getByRole('group', { name: 'Change the picked items' })).getByRole('button', {
      name: 'Forget',
    }),
  );

  const early = rendered.queryByText('The shed keeps a copy for a week.');
  const question = rendered.getByText(/^Forget 1 item for good\?/u).textContent;

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const shown = await rendered.findByText('The shed keeps a copy for a week.');

  expect(early).toBeNull();
  expect(shown).toBeInTheDocument();

  expect(question).toBe(
    "Forget 1 item for good? You cannot undo it. Copies in messages, replies, notes and summaries stay. Backups you've already made keep it until you delete them. The model provider keeps anything nixie already sent it.",
  );
});

test('it says of an empty list of unused items only what holds for a store of any age', async () => {
  const stub = buildStubNixie({
    'memory.list-unused': { items: [], total: 0, sinceMs: null, after: null },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'unused' }} />,
    { nixie: stub.nixie },
  );

  const empty = await rendered.findByText(
    'No unpinned item in use has gone more than 60 days without coming up.',
  );

  expect(empty).toBeInTheDocument();
});

test('it asks whose the items are before it moves items of more than one kind', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'topic',
      lines: (['shared', 'self'] as const).map((subject) => ({
        itemID: `item-${subject}`,
        shortID: `m-${subject}`,
        gist: 'bean row',
        topic: 'Garden',
        subject,
        isPinned: false,
        version: 1,
      })),
      total: 2,
      after: null,
    },
    'memory.move-topic': { kind: 'moved', active: 2, retired: 0 },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const first = await rendered.findByRole('checkbox', { name: 'Pick m-shared' });

  await user.click(first);
  await user.click(rendered.getByRole('button', { name: 'Move' }));

  const sharedAlone = rendered.getByRole('option', { name: 'About you both', selected: true });

  await user.click(rendered.getByRole('button', { name: 'Keep them as they are' }));
  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-self' }));
  await user.click(rendered.getByRole('button', { name: 'Move' }));
  await user.type(rendered.getByRole('textbox', { name: 'New topic' }), 'Beds');

  const press = rendered.getByRole('button', { name: 'Move them' });
  const isHeld = press.hasAttribute('disabled');

  await user.selectOptions(rendered.getByRole('combobox', { name: 'Whose it is' }), 'shared');

  expect({
    sharedAlone: sharedAlone.textContent,
    isHeld,
    isHeldAfter: press.hasAttribute('disabled'),
  }).toStrictEqual({
    sharedAlone: 'About you both',
    isHeld: true,
    isHeldAfter: false,
  });
});

test('it forgets the versions that the list showed when you opened the confirmation', async () => {
  const user = userEvent.setup();

  const line = {
    itemID: 'item-1',
    shortID: 'm-1',
    gist: 'bean row',
    topic: 'Garden',
    subject: 'owner' as const,
    isPinned: false,
    version: 1,
  };

  const stub = buildStubNixie({
    'memory.recall': { kind: 'topic', lines: [line], total: 1, after: null },
    'memory.forget': { kind: 'forgotten', itemIDs: ['item-1'] },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const box = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(box);

  await user.click(
    within(rendered.getByRole('group', { name: 'Change the picked items' })).getByRole('button', {
      name: 'Forget',
    }),
  );

  focusManager.setFocused(false);

  onTestFinished(() => {
    focusManager.setFocused(undefined);
  });

  stub.updateValue('memory.recall', {
    kind: 'topic',
    lines: [{ ...line, gist: 'bean row, edited since', version: 2 }],
    total: 1,
    after: null,
  });

  // The page reads again as you come back to it.
  act(() => {
    focusManager.setFocused(true);
  });

  await rendered.findByRole('link', { name: 'bean row, edited since' });
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect(
      stub.calls.filter((call) => call.operation === 'memory.forget').map((call) => call.input),
    ).toStrictEqual([{ items: [{ itemID: 'item-1', version: 1, state: 'active' }] }]);
  });
});

test('it lists an item whose words are damaged to tick, and opens nothing for it', async () => {
  const stub = buildStubNixie({
    'memory.list': {
      items: [
        {
          kind: 'damaged',
          createdAtMs: 1,
          changedAtMs: 1,
          itemID: 'item-1',
          shortID: 'm-1',
          version: 1,
          state: 'retired',
        },
      ],
      total: 1,
      after: null,
      core: { items: 0, tokens: 0, budgetTokens: 2000 },
    },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'retired' }} />,
    { nixie: stub.nixie },
  );

  const row = await rendered.findByRole('listitem', { name: 'm-1' });

  expect({
    boxes: within(row).getAllByRole('checkbox').length,
    links: within(row).queryAllByRole('link').length,
  }).toStrictEqual({ boxes: 1, links: 0 });
});

test('it saves no export once this browser is locked', async () => {
  const user = userEvent.setup();
  const lock = buildStubLock();

  const stub = buildStubNixie({
    'memory.list': {
      items: [],
      total: 0,
      after: null,
      core: { items: 0, tokens: 0, budgetTokens: 2000 },
    },
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
    lock: lock.lock,
  });

  const save = await rendered.findByRole('button', { name: 'Export' });

  lock.update({ kind: 'covered' });

  await user.click(save);

  const alert = await rendered.findByText(/The export saved nothing/u);

  expect(alert.textContent).toBe(
    'The export saved nothing. This browser locked before it was ready.',
  );
});

test('it closes an open confirmation when you untick an item, so the item stays', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'topic',
      lines: ['item-1', 'item-2'].map((itemID, index) => ({
        itemID,
        shortID: `m-${String(index + 1)}`,
        gist: `bean row ${String(index + 1)}`,
        topic: 'Garden',
        subject: 'owner',
        isPinned: false,
        version: 1,
      })),
      total: 2,
      after: null,
    },
    'memory.forget': { kind: 'forgotten', itemIDs: ['item-1'] },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const pressForget = () =>
    user.click(
      within(rendered.getByRole('group', { name: 'Change the picked items' })).getByRole('button', {
        name: 'Forget',
      }),
    );

  const first = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(first);
  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-2' }));

  await pressForget();

  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-2' }));

  const open = rendered.queryAllByRole('button', { name: 'Forget for good' }).length;

  await pressForget();

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect({
      open,
      forgets: stub.calls
        .filter((call) => call.operation === 'memory.forget')
        .map((call) => call.input),
    }).toStrictEqual({
      open: 0,
      forgets: [{ items: [{ itemID: 'item-1', version: 1, state: 'active' }] }],
    });
  });
});
