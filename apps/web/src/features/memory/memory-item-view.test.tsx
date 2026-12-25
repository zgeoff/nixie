import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { MemoryItemView } from './memory-item-view.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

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

test("it shows each module's line once an item is forgotten, and not before", async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': { kind: 'recalled', items: [buildMockMemoryItem()], missing: [] },
    'memory.forget': { kind: 'forgotten', itemID: 'item-1' },
  });

  const rendered = render(<MemoryItemView itemID="item-1" onClosed={() => {}} />, {
    nixie: stub.nixie,
    modules: [{ name: 'shed', AfterForget: () => <p>The shed keeps a copy for a week.</p> }],
  });

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);

  const early = rendered.queryByText('The shed keeps a copy for a week.');

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const line = await rendered.findByText('The shed keeps a copy for a week.');

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it retires an item under a new ID once the page showed it retired, and you restored it', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    {
      'kernel.actors': [],
      'memory.recall': { kind: 'recalled', items: [buildMockMemoryItem()], missing: [] },
    },
    {
      'memory.retire': { kind: 'stopped', hasBegun: false },
      'memory.restore': { kind: 'done', actionID: 'action-1', value: {} },
    },
  );

  const rendered = render(<MemoryItemView itemID="item-1" onClosed={() => {}} />, {
    nixie: stub.nixie,
  });

  const press = async (name: string): Promise<void> => {
    const button = await rendered.findByRole('button', { name });

    await user.click(button);
  };

  await press('Retire');

  // the read after the press finds the item retired, though the press got no answer
  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem({ state: 'retired' })],
    missing: [],
  });

  await press('Retire this item');
  await press('Keep it as it is');
  await press('Restore');

  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem()],
    missing: [],
  });

  await press('Restore this item');
  await press('Retire');
  await press('Retire this item');

  const ids = stub.calls
    .filter((call) => call.operation === 'memory.retire')
    .map((call) => call.clientActionID);

  expect({ presses: ids.length, names: new Set(ids).size }).toStrictEqual({ presses: 2, names: 2 });
});
