import { expect, onTestFinished, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { MemoryItemView } from './memory-item-view.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';
import type { MemoryItem } from './types.ts';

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
      <MemoryItemView itemID="item-1" />
    </CatchUpContext>,
    { nixie: stub.nixie },
  );

  const user = userEvent.setup();

  const actions = await rendered.findByRole('button', { name: 'Memory actions' });

  await user.click(actions);

  const off = rendered
    .getAllByRole('menuitem')
    .filter((button) => button.hasAttribute('disabled'))
    .map((button) => button.textContent);

  expect(off).toStrictEqual(['Retire', 'Forget']);
});

test('it confirms the selected item was forgotten', async () => {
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

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const actions = await rendered.findByRole('button', { name: 'Memory actions' });

  await user.click(actions);

  const forget = rendered.getByRole('menuitem', { name: 'Forget' });

  await user.click(forget);

  const confirm = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  await user.click(confirm);

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent('The item is forgotten.');
});

test('it warns of older backups once an item is forgotten, and not before', async () => {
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

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const actions = await rendered.findByRole('button', { name: 'Memory actions' });

  await user.click(actions);

  const forget = rendered.getByRole('menuitem', { name: 'Forget' });

  await user.click(forget);

  const early = rendered.queryByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  const confirm = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  await user.click(confirm);

  const line = await rendered.findByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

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

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const press = async (name: string, role = 'button'): Promise<void> => {
    const button = await rendered.findByRole(role, { name });

    await user.click(button);
  };

  await press('Memory actions');
  await press('Retire', 'menuitem');

  // the read after the press finds the item retired, though the press got no answer
  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem({ state: 'retired' })],
    missing: [],
    after: null,
  });

  await press('Retire this item');
  await press('Keep it as it is');
  await press('Memory actions');
  await press('Restore', 'menuitem');

  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem()],
    missing: [],
    after: null,
  });

  await press('Restore this item');
  await press('Memory actions');
  await press('Retire', 'menuitem');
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

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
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
    'memory.retire': {
      kind: 'written',
      itemID: 'item-1',
      shortID: 'm-7',
      version: 3,
      wordsVersion: 2,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const topic = await rendered.findByRole('textbox', { name: 'Topic' });

  await user.clear(topic);
  await user.type(topic, 'Balcony');

  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem({ version: 3 })],
    missing: [],
    after: null,
  });

  await user.click(rendered.getByRole('button', { name: 'Memory actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Retire' }));
  await user.click(rendered.getByRole('button', { name: 'Retire this item' }));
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

test.each<[string, Partial<MemoryItem>, string, object]>([
  ['Retire', {}, 'memory.retire', { itemID: 'item-1', version: 2 }],
  ['Restore', { state: 'retired' }, 'memory.restore', { itemID: 'item-1', version: 2 }],
  [
    'Forget',
    { state: 'retired' },
    'memory.forget',
    { items: [{ itemID: 'item-1', version: 2, state: 'retired' }] },
  ],
])('it sends %s only once you confirm it', async (label, held, operation, input) => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem(held)],
      missing: [],
      after: null,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const listSent = () =>
    stub.calls.filter((call) => call.operation === operation).map((call) => call.input);

  const actions = await rendered.findByRole('button', { name: 'Memory actions' });

  await user.click(actions);

  const press = rendered.getByRole('menuitem', { name: label });

  await user.click(press);
  await user.click(rendered.getByRole('button', { name: 'Keep it as it is' }));
  await user.click(actions);
  await user.click(rendered.getByRole('menuitem', { name: label }));

  const early = listSent();
  const confirm = rendered.getByRole('button', { name: /^\w+ (?:this item|for good)$/u });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  await user.click(confirm);

  await waitFor(() => {
    expect({ early, sent: listSent() }).toStrictEqual({ early: [], sent: [input] });
  });
});

test('it says why nothing changed when the item changed after you opened a change, beside its new words', async () => {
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
      'memory.retire': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'stale' },
        sentence: 'Item m-7 changed since you read it.',
      },
    },
  );

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const actions = await rendered.findByRole('button', { name: 'Memory actions' });

  await user.click(actions);

  const retire = rendered.getByRole('menuitem', { name: 'Retire' });

  await user.click(retire);

  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem({ version: 3, text: 'Waters the ferns on Fridays' })],
    missing: [],
    after: null,
  });

  await user.click(rendered.getByRole('button', { name: 'Retire this item' }));

  const words = await rendered.findByDisplayValue('Waters the ferns on Fridays');

  expect(words).toBeInTheDocument();

  expect(rendered.getByRole('alert').textContent).toBe(
    'The change did not finish. Item m-7 changed since you read it.',
  );
});

test('it lists each version with its writer, its source and the words it changed, the newest first', async () => {
  const user = userEvent.setup();

  const version = {
    isRemoved: false as const,
    atMs: 1_800_000_000_000,
    actorID: 'actor-you',
    gist: 'fern watering',
    topic: 'home/garden',
    untilMs: null,
    writtenBy: 'owner' as const,
    threadID: null,
    model: null,
    sources: [],
    replacedBy: null,
  };

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [
        buildMockMemoryItem({
          version: 3,
          text: 'Waters the ferns on Fridays',
          history: [
            { version: 1, isRemoved: true },
            {
              ...version,
              version: 2,
              text: 'Waters the ferns on Mondays',
              writtenBy: 'assistant',
              threadID: 'thread-ferns',
              model: 'stub-model-1',
              replacedBy: 3,
              sources: [
                {
                  source: { type: 'threads.message', id: 'message-1' },
                  isForgotten: false,
                  words: 'Mondays are fern days.',
                },
              ],
            },
            { ...version, version: 3, text: 'Waters the ferns on Fridays' },
          ],
        }),
      ],
      missing: [],
      after: null,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
    modules: [
      {
        name: 'threads',
        describeThread: () => Promise.resolve({ label: 'Fern care', to: '/threads/ferns' }),
      },
    ],
  });

  const draft = await rendered.findByRole('textbox', { name: 'Topic' });

  await user.type(draft, '/deck');

  const changes = rendered.getByText('Changes since version 2');

  await user.click(changes);

  expect(changes.closest('details')?.querySelector('del')?.textContent).toBe('Mondays');
  expect(changes.closest('details')?.querySelector('ins')?.textContent).toBe('Fridays');
  expect(rendered.getByText('Written by').nextSibling).toHaveTextContent('You');

  const picker = rendered.getByRole('region', { name: 'History' });

  expect(within(picker).getByText('Version 1 was removed.')).toBeVisible();

  await user.click(within(picker).getByRole('button', { name: 'Version 2' }));
  await rendered.findByText(/^nixie in Fern care/u);

  expect(rendered.queryByRole('textbox')).toBeNull();
  expect(rendered.queryByRole('button', { name: 'Memory actions' })).toBeNull();
  expect(rendered.getByText('Read only')).toBeVisible();
  expect(rendered.getByText('Waters the ferns on Mondays')).toBeVisible();
  expect(rendered.getByText(/stub-model-1/u)).toBeVisible();
  expect(rendered.getByText(/Mondays are fern days/u)).toBeVisible();
  expect(rendered.queryByRole('button', { name: 'Older' })).toBeNull();

  await user.click(rendered.getByRole('button', { name: 'Newer' }));

  expect(rendered.getByRole('textbox', { name: 'Topic' })).toHaveValue('home/garden/deck');

  await user.click(rendered.getByRole('button', { name: 'Older' }));

  expect(rendered.getByText('Version 2 of 3')).toBeVisible();

  await user.click(rendered.getByRole('button', { name: 'Latest version' }));

  expect(rendered.getByRole('textbox', { name: 'Topic' })).toHaveValue('home/garden/deck');
});

test('it shows the photo that an item came from', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [
        buildMockMemoryItem({
          sources: [
            { source: { type: 'files.file', id: 'file-1' }, isForgotten: false, words: null },
          ],
        }),
      ],
      missing: [],
      after: null,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
    modules: [{ name: 'shed', FileView: (props) => <img alt={`photo ${props.file}`} /> }],
  });

  const sources = await rendered.findByRole('list', { name: 'Sources' });

  expect(within(sources).getByRole('img', { name: 'photo file-1' })).toBeInTheDocument();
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

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const sources = await rendered.findByRole('list', { name: 'Sources' });

  expect(
    within(sources)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual([
    'threads.message message-1“I water the ferns on Mondays.”',
    'A source that you forgot',
  ]);
});

test('it shows the item as nixie saved it when nixie files your topic under another spelling', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem()],
      missing: [],
      after: null,
    },
    'memory.edit': {
      kind: 'written',
      itemID: 'item-1',
      shortID: 'm-7',
      version: 3,
      wordsVersion: 2,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const topic = await rendered.findByRole('textbox', { name: 'Topic' });

  await user.clear(topic);
  await user.type(topic, 'balcony');

  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem({ version: 3, topic: 'Balcony' })],
    missing: [],
    after: null,
  });

  await user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByText('Version 3 of 3');

  expect({
    topic: rendered.queryByDisplayValue('Balcony'),
    warning: rendered.queryByText(/This item changed since you began/u),
  }).toStrictEqual({ topic, warning: null });
});

test('it keeps what you typed during your own save, and lets you save it next', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem()],
      missing: [],
      after: null,
    },
    'memory.edit': {
      kind: 'written',
      itemID: 'item-1',
      shortID: 'm-7',
      version: 3,
      wordsVersion: 3,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const gist = await rendered.findByRole('textbox', { name: 'In one line' });

  const gate = stub.hold('memory.edit');

  await user.clear(gist);
  await user.type(gist, 'fern');
  await user.type(rendered.getByRole('textbox', { name: 'Topic' }), ' ');
  await user.click(rendered.getByRole('button', { name: 'Save' }));
  await user.type(gist, ' care');

  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem({ version: 3, gist: 'fern', topic: 'Balcony' })],
    missing: [],
    after: null,
  });

  gate.resolve();

  await rendered.findByText('Version 3 of 3');

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  await user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(
      stub.calls.filter((call) => call.operation === 'memory.edit').map((call) => call.input),
    ).toStrictEqual([
      { itemID: 'item-1', version: 2, gist: 'fern' },
      { itemID: 'item-1', version: 3, gist: 'fern care' },
    ]);
  });
});

test('it keeps the old words when you type them back during your own save', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem({ topic: 'Garden' })],
      missing: [],
      after: null,
    },
    'memory.edit': {
      kind: 'written',
      itemID: 'item-1',
      shortID: 'm-7',
      version: 3,
      wordsVersion: 2,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const topic = await rendered.findByRole('textbox', { name: 'Topic' });

  const gate = stub.hold('memory.edit');

  await user.clear(topic);
  await user.type(topic, 'balcony');
  await user.click(rendered.getByRole('button', { name: 'Save' }));
  await user.clear(topic);
  await user.type(topic, 'Garden');

  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem({ version: 3, topic: 'Balcony' })],
    missing: [],
    after: null,
  });

  gate.resolve();

  await rendered.findByText('Version 3 of 3');

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  expect(topic).toHaveValue('Garden');
});

test('it shows no warning when the item reads as saved before your save is answered', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem()],
      missing: [],
      after: null,
    },
  });

  const rendered = renderWithRouter(<MemoryItemView itemID="item-1" />, {
    nixie: stub.nixie,
  });

  const topic = await rendered.findByRole('textbox', { name: 'Topic' });

  const gate = stub.hold('memory.edit');

  onTestFinished(() => {
    gate.resolve();
  });

  await user.clear(topic);
  await user.type(topic, 'balcony');
  await user.click(rendered.getByRole('button', { name: 'Save' }));

  stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem({ version: 3, topic: 'Balcony' })],
    missing: [],
    after: null,
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('Version 3 of 3');

  expect(rendered.queryByText(/This item changed since you began/u)).toBeNull();
});
