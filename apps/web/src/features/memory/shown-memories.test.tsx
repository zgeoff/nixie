import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { ShownMemories } from './shown-memories.tsx';

test('it opens to the words each memory had then, and to none of a forgotten one', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.read-versions': {
      versions: [
        { itemID: 'item-1', shortID: 'm-1', version: 2, text: 'Waters the ferns on Mondays' },
        { itemID: 'item-2', shortID: 'm-2', version: 1, text: null },
      ],
    },
  });

  const rendered = renderWithRouter(
    <ShownMemories
      versions={[
        { itemID: 'item-1', version: 2 },
        { itemID: 'item-2', version: 1 },
      ]}
    />,
    { nixie: stub.nixie },
  );

  const view = await rendered.findByRole('button', { name: 'View memories' });

  await user.click(view);

  const list = await rendered.findByRole('list', { name: 'Memories in view' });

  expect(
    within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual([
    'm-1 Waters the ferns on MondaysWaters the ferns on MondaysOpen in memory',
    'm-2 Forgotten',
  ]);
});
