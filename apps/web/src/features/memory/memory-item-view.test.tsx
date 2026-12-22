import { expect, test } from 'bun:test';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { MemoryItemView } from './memory-item-view.tsx';

test('it lets you open no change of an item while the page catches up', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [
        {
          itemID: 'item-1',
          shortID: 'm-7',
          version: 2,
          state: 'active',
          subject: 'owner',
          provenance: 'owner',
          text: 'Waters the ferns on Mondays',
          gist: 'fern watering',
          topic: 'home/garden',
          triggers: [],
          isPinned: false,
          untilMs: null,
          createdAtMs: 1,
          editedAtMs: 2,
          sources: [],
        },
      ],
      missing: [],
    },
  });

  const rendered = render(
    <CatchUpContext value={{ late: ['memory.recall'], addWait: () => () => {}, isWaiting: true }}>
      <MemoryItemView itemID="item-1" onClosed={() => {}} />
    </CatchUpContext>,
    { nixie: stub.nixie },
  );

  await rendered.findByText('Waters the ferns on Mondays');

  const off = rendered
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('disabled'))
    .map((button) => button.textContent);

  expect(off).toStrictEqual(['Pin', 'Retire', 'Forget']);
});
