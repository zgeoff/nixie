import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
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

test('it says a message that quotes the forgotten item may stay when a record of it was damaged', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [
        {
          itemID: 'item-1',
          shortID: 'mem1',
          version: 1,
          state: 'active',
          subject: 'owner',
          provenance: 'owner',
          text: 'Likes rain',
          gist: 'Likes rain',
          topic: '',
          triggers: [],
          isPinned: false,
          untilMs: null,
          createdAtMs: 1_800_000_000_000,
          editedAtMs: 1_800_000_000_000,
          sources: [],
        },
      ],
      missing: [],
    },
    'memory.forget': { kind: 'forgotten', itemID: 'item-1', mayLeaveQuotes: true },
  });

  const rendered = render(<MemoryItemView itemID="item-1" onClosed={() => {}} />, {
    nixie: stub.nixie,
  });

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent(
    'The item is forgotten. One of its records was damaged, so a message that quotes it may stay.',
  );
});
