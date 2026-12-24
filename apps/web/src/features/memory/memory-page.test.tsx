import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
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
  const pinned = await rendered.findByRole('list', { name: 'Pinned items' });

  expect({
    topic: topic.closest('li')?.textContent,
    pinned: within(pinned).getByRole('link').textContent,
    space: rendered.getByRole('meter').closest('p')?.textContent.trim(),
  }).toStrictEqual({ topic: 'Garden 4', pinned: 'fern watering', space: '12 of 2000 tokens used' });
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
    'Forget everything in memory? 14 items will go, with every version. Only a backup can bring them back.',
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
