import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { MemoryShownItems } from './memory-shown-items.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test('it shows a memory as it was in the version the turn was shown', async () => {
  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'recalled',
      missing: [],
      items: [
        buildMockMemoryItem({
          itemID: 'item-1',
          text: 'Waters the ferns on Fridays',
          history: [
            {
              version: 2,
              isRemoved: false,
              atMs: 1,
              actorID: 'actor-you',
              text: 'Waters the ferns on Mondays',
            },
          ],
        }),
      ],
    },
  });

  const rendered = render(<MemoryShownItems items={[{ id: 'item-1', version: 2 }]} />, {
    nixie: stub.nixie,
  });

  const memory = await rendered.findByText('m-7 · Waters the ferns on Mondays');

  expect(memory).toBeVisible();
});

test('it opens a memory to its whole text', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'recalled',
      missing: [],
      items: [
        buildMockMemoryItem({
          itemID: 'item-1',
          history: [
            {
              version: 2,
              isRemoved: false,
              atMs: 1,
              actorID: 'actor-you',
              text: 'Waters the ferns\nEvery Monday',
            },
          ],
        }),
      ],
    },
  });

  const rendered = render(<MemoryShownItems items={[{ id: 'item-1', version: 2 }]} />, {
    nixie: stub.nixie,
  });

  const line = await rendered.findByText('m-7 · Waters the ferns…');

  await user.click(line);

  expect(rendered.getByText(/Every Monday/u)).toBeVisible();
});

test('it shows every memory of a turn that was shown more than one read answers', async () => {
  const stub = buildStubNixie({});

  stub.updateValueByInput('memory.recall', (input) => {
    const itemIDs = pickField(input, 'itemIDs');

    return {
      kind: 'recalled',
      missing: [],
      items: (Array.isArray(itemIDs) ? itemIDs : []).map((itemID) =>
        buildMockMemoryItem({
          itemID: String(itemID),
          shortID: String(itemID),
          history: [
            {
              version: 1,
              isRemoved: false,
              atMs: 1,
              actorID: 'actor-you',
              text: `Fern ${String(itemID)}`,
            },
          ],
        }),
      ),
    };
  });

  const rendered = render(
    <MemoryShownItems
      items={Array.from({ length: 51 }, (_, index) => ({ id: `item-${index}`, version: 1 }))}
    />,
    { nixie: stub.nixie },
  );

  const last = await rendered.findByText('item-50 · Fern item-50');

  expect(last).toBeVisible();
  expect(rendered.getByText('item-0 · Fern item-0')).toBeVisible();
});

test('it says that a memory you forgot since is forgotten', async () => {
  const stub = buildStubNixie({
    'memory.recall': { kind: 'recalled', missing: ['item-1'], items: [] },
  });

  const rendered = render(<MemoryShownItems items={[{ id: 'item-1', version: 2 }]} />, {
    nixie: stub.nixie,
  });

  const memory = await rendered.findByText('item-1 · forgotten');

  expect(memory).toBeVisible();
});

test('it says when the text of a memory did not load', async () => {
  const stub = buildStubNixie(
    {},
    { 'memory.recall': { kind: 'failed', actionID: 'a', reason: 'the disk is full' } },
  );

  const rendered = render(<MemoryShownItems items={[{ id: 'item-1', version: 2 }]} />, {
    nixie: stub.nixie,
  });

  const memory = await rendered.findByText('item-1 · Its text did not load.');

  expect(memory).toBeVisible();
});
