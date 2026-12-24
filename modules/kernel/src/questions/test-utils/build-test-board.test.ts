import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { PinnedCard } from './build-test-board.ts';
import { buildTestBoard } from './build-test-board.ts';

test('it pins a card with its text and no edit', async () => {
  const pinned: PinnedCard[] = [];

  const board = buildTestBoard({
    check: () => {},
    prepare: () => Promise.resolve(),
    hidesText: () => false,
    onPinned: (card) => {
      pinned.push(card);
    },
  });

  const testHost = await startTestHost({ features: [board.feature] });
  const result = await testHost.capability().act('board.pin', { text: 'Sweep the porch' });

  expect({ kind: result.kind, pinned }).toStrictEqual({
    kind: 'done',
    pinned: [{ text: 'Sweep the porch', edits: [] }],
  });
});
