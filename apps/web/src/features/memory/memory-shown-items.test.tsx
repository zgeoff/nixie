import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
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
