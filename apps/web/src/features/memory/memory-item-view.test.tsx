import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { MemoryItemView } from './memory-item-view.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test('it lets you open no change of an item while the page catches up', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem()],
      missing: [],
      after: null,
    },
  });

  const rendered = renderWithRouter(
    <CatchUpContext value={{ late: ['memory.recall'], addWait: () => () => {}, isWaiting: true }}>
      <MemoryItemView itemID="item-1" onClosed={() => {}} />
    </CatchUpContext>,
    { nixie: stub.nixie },
  );

  await rendered.findByRole('button', { name: 'Pin' });

  const off = rendered
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('disabled'))
    .map((button) => button.textContent);

  expect(off).toStrictEqual(['Pin', 'Retire', 'Forget', 'Save']);
});

test('it says a message that quotes the forgotten item may stay when a record of it was damaged', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem()],
      missing: [],
      after: null,
    },
    'memory.forget': { kind: 'forgotten', itemIDs: ['item-1'], mayLeaveQuotes: true },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" onClosed={() => {}} />, {
    nixie: stub.nixie,
  });

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);

  const confirm = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  await user.click(confirm);

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent(
    'The item is forgotten. One of its records was damaged, so a message that quotes it may stay.',
  );
});

test("it shows each module's line once an item is forgotten, and not before", async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem()],
      missing: [],
      after: null,
    },
    'memory.forget': { kind: 'forgotten', itemIDs: ['item-1'] },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" onClosed={() => {}} />, {
    nixie: stub.nixie,
    modules: [{ name: 'shed', AfterForget: () => <p>The shed keeps a copy for a week.</p> }],
  });

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);

  const early = rendered.queryByText('The shed keeps a copy for a week.');
  const confirm = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  await user.click(confirm);

  const line = await rendered.findByText('The shed keeps a copy for a week.');

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it retires an item under a new ID once the page showed it retired, and you restored it', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    {
      'kernel.actors': [],
      'memory.recall': {
        kind: 'recalled',
        items: [buildMockMemoryItem()],
        missing: [],
        after: null,
      },
    },
    {
      'memory.retire': { kind: 'stopped', hasBegun: false },
      'memory.restore': { kind: 'done', actionID: 'action-1', value: {} },
    },
  );

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" onClosed={() => {}} />, {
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
    after: null,
  });

  await press('Retire this item');
  await press('Keep it as it is');
  await press('Restore');

  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem()],
    missing: [],
    after: null,
  });

  await press('Restore this item');
  await press('Retire');
  await press('Retire this item');

  const ids = stub.calls
    .filter((call) => call.operation === 'memory.retire')
    .map((call) => call.clientActionID);

  expect({ presses: ids.length, names: new Set(ids).size }).toStrictEqual({ presses: 2, names: 2 });
});

test('it sends a correction with the changed fields alone, at the version you typed over', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem({ version: 3 })],
      missing: [],
      after: null,
    },
    'memory.edit': {
      kind: 'written',
      itemID: 'item-1',
      shortID: 'm-7',
      version: 4,
      wordsVersion: 4,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" onClosed={() => {}} />, {
    nixie: stub.nixie,
  });

  const words = await rendered.findByRole('textbox', { name: 'What nixie remembers' });

  await user.clear(words);
  await user.type(words, 'Waters the ferns on Fridays');
  await user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(
      stub.calls.filter((call) => call.operation === 'memory.edit').map((call) => call.input),
    ).toStrictEqual([{ itemID: 'item-1', version: 3, text: 'Waters the ferns on Fridays' }]);
  });
});

test('it keeps what you typed, and saves nothing, when the item changes under you', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem()],
      missing: [],
      after: null,
    },
    'memory.pin': {
      kind: 'written',
      itemID: 'item-1',
      shortID: 'm-7',
      version: 3,
      wordsVersion: 2,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" onClosed={() => {}} />, {
    nixie: stub.nixie,
  });

  const topic = await rendered.findByRole('textbox', { name: 'Topic' });

  await user.clear(topic);
  await user.type(topic, 'Balcony');

  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem({ version: 3, isPinned: true })],
    missing: [],
    after: null,
  });

  await user.click(rendered.getByRole('button', { name: 'Pin' }));
  await user.click(rendered.getByRole('button', { name: 'Pin this item' }));
  await rendered.findByText(/This item changed since you began/u);

  const field = rendered.getByRole('textbox', { name: 'Topic' });
  const save = rendered.getByRole('button', { name: 'Save' });

  expect({
    isKept: field.matches('[value="Balcony"]'),
    isOff: save.matches(':disabled'),
  }).toStrictEqual({
    isKept: true,
    isOff: true,
  });
});

test('it opens each source to its words, and a forgotten one to none', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [
        buildMockMemoryItem({
          sources: [
            {
              source: { type: 'threads.message', id: 'message-1' },
              isForgotten: false,
              words: 'I water the ferns on Mondays.',
            },
            {
              source: { type: 'threads.message', id: 'message-2' },
              isForgotten: true,
              words: null,
            },
          ],
        }),
      ],
      missing: [],
      after: null,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" onClosed={() => {}} />, {
    nixie: stub.nixie,
  });

  const sources = await rendered.findByRole('list', { name: 'Sources' });

  expect(
    within(sources)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual([
    'threads.message message-1: “I water the ferns on Mondays.”',
    'a source that you forgot',
  ]);
});
