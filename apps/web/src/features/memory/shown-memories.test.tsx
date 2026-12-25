import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { ShownMemories } from './shown-memories.tsx';

test('it opens to the words and score each memory had then, and to neither of a forgotten one', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.read-versions': {
      versions: [
        {
          itemID: 'item-1',
          shortID: 'm-1',
          version: 2,
          text: 'Waters the ferns on Mondays',
          score: 7.456,
        },
        { itemID: 'item-2', shortID: 'm-2', version: 1, text: null, score: null },
        { itemID: 'item-3', shortID: 'm-3', version: 1, text: 'Keeps bees', score: null },
      ],
    },
  });

  const asked = {
    threadID: 'conversation',
    untilMs: 1_800_000_000_000,
    versions: [
      { itemID: 'item-1', version: 2 },
      { itemID: 'item-2', version: 1 },
      { itemID: 'item-3', version: 1 },
    ],
  };

  const rendered = renderWithRouter(<ShownMemories {...asked} />, { nixie: stub.nixie });

  const view = await rendered.findByRole('button', { name: 'View memories' });

  await user.click(view);

  const list = await rendered.findByRole('list', { name: 'Memories in view' });

  expect(
    within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual([
    'm-1 · 7.46 Waters the ferns on MondaysWaters the ferns on MondaysOpen in memory',
    'm-2 Forgotten',
    'm-3 · – Keeps beesKeeps beesOpen in memory',
  ]);

  expect(stub.calls.map((call) => call.input)).toStrictEqual([asked]);
});
