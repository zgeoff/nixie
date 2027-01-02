import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { agentsModule } from '../../modules/index.ts';
import { burstQuietMs } from '../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { PAGE_SCROLL_ID } from '../../system/shell/constants.ts';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubLock } from '../../system/test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { memoryModule } from './memory-module.tsx';
import { MemoryPage } from './memory-page.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';
import type { MemorySearch } from './types.ts';

function setupTest() {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const stub = buildStubNixie({});

  return {
    stub,
    timer,
    nixie: {
      ...stub.nixie,
      startTimer: timer.startTimer,
      client: { ...stub.nixie.client, follow: streams.clientFollow },
    },
    pushErasedEvent: (itemID: string) => {
      streams.opened[0]?.push({
        kind: 'event',
        event: buildMockWireEvent({
          eventKind: 'events.erased',
          subject: { type: 'memory.item', id: itemID },
          references: [{ role: 'erases', target: { type: 'events.event', id: 'event-1' } }],
          clear: { count: 1, target: 'subject' },
        }),
      });
    },
  };
}

test('it shows only actions for the open item and keeps the way back when another browser forgets it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.actors', []);
  ctx.stub.updateValue('memory.list', { items: [], total: 0, after: null });

  ctx.stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem()],
    missing: [],
    after: null,
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <MemoryPage onSearch={() => {}} search={{ view: 'retired', item: 'item-1' }} />
    </LiveProvider>,
    { nixie: ctx.nixie, modules: [memoryModule] },
  );

  await rendered.findByDisplayValue('Waters the ferns on Mondays');

  expect(rendered.getByRole('button', { name: 'Memory actions' })).toBeVisible();
  expect(rendered.queryByRole('button', { name: 'All of memory' })).toBeNull();

  ctx.stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [],
    missing: ['item-1'],
    after: null,
  });

  ctx.pushErasedEvent('item-1');

  await waitFor(() => {
    act(() => {
      ctx.timer.advance(burstQuietMs);
    });

    expect(rendered.queryByDisplayValue('Waters the ferns on Mondays')).toBeNull();
  });

  expect(rendered.getByRole('link', { name: 'Back to memory' })).toHaveAttribute(
    'href',
    '/memory?view=retired',
  );
});

test('it opens with what is new this week, and the topics', async () => {
  const stub = buildStubNixie({
    'memory.list': {
      items: [{ kind: 'item', item: buildMockMemoryItem() }],
      total: 1,
      after: null,
    },
    'memory.recall': {
      kind: 'topics',
      topics: [{ topic: 'Garden', subject: 'owner', count: 4 }],
      total: 1,
      after: null,
    },
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const topic = await rendered.findByRole('link', { name: 'Garden' });
  const fresh = await rendered.findByRole('list', { name: 'New this week' });

  expect({
    topic: topic.closest('li')?.textContent,
    fresh: within(fresh).getByRole('link').textContent,
    words: within(fresh).getByText('Waters the ferns on Mondays').textContent,
    sections: rendered.getAllByRole('heading', { level: 2 }).map((title) => title.textContent),
  }).toStrictEqual({
    topic: 'Garden 4',
    fresh: 'fern watering',
    words: 'Waters the ferns on Mondays',
    sections: ['New this week', 'Topics'],
  });
});

test('it shows how many active memories you have loaded for the selected owner', async () => {
  const stub = buildStubNixie({
    'memory.list': {
      items: [{ kind: 'item', item: buildMockMemoryItem() }],
      total: 84,
      after: 'next-page',
    },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'active', whose: 'system' }} />,
    { nixie: stub.nixie },
  );

  const list = await rendered.findByRole('region', { name: 'All active memories' });

  await within(list).findByRole('button', { name: 'Show more' });

  expect({
    progress: within(list).getByText('1 of 84').textContent,
    requested: stub.calls
      .filter((call) => call.operation === 'memory.list')
      .map((call) => call.input),
  }).toStrictEqual({ progress: '1 of 84', requested: [{ state: 'active', whose: 'system' }] });
});

test('it shows more new items than one page holds', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
  });

  stub.updateValueByInput('memory.list', (input) => {
    const isFirst = pickField(input, 'after') === undefined;
    const gist = isFirst ? 'fern watering' : 'kettle line';
    const item = buildMockMemoryItem({ itemID: gist, gist });

    return { items: [{ kind: 'item', item }], total: 2, after: isFirst ? 'page-2' : null };
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const more = await rendered.findByRole('button', { name: 'Show more' });

  await user.click(more);

  const second = await rendered.findByRole('link', { name: 'kettle line' });

  const fresh = rendered.getByRole('list', { name: 'New this week' });

  expect(fresh.contains(second)).toBe(true);
  expect(within(fresh).getAllByRole('link')).toHaveLength(2);
});

test('it moves the items you tick in one action', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'topic',
      lines: ['item-1', 'item-2', 'item-3'].map((itemID, index) => ({
        itemID,
        shortID: `m-${String(index + 1)}`,
        agentID: 'agent-1',
        isSystem: false,
        gist: `bean row ${String(index + 1)}`,
        topic: 'Garden',
        subject: 'owner',
        version: 1,
      })),
      total: 3,
      after: null,
    },
    'memory.move-topic': { kind: 'moved', active: 2, retired: 0 },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const first = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(first);
  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-3' }));
  await user.click(rendered.getByRole('button', { name: 'Move' }));
  await user.type(rendered.getByRole('textbox', { name: 'New topic' }), 'Garden/Beans');
  await user.click(rendered.getByRole('button', { name: 'Move them' }));

  await waitFor(() => {
    expect(
      stub.calls.filter((call) => call.operation === 'memory.move-topic').map((call) => call.input),
    ).toStrictEqual([
      {
        items: ['item-1', 'item-3'],
        expected: [
          { itemID: 'item-1', version: 1, state: 'active' },
          { itemID: 'item-3', version: 1, state: 'active' },
        ],
        to: { topic: 'Garden/Beans', subject: 'owner' },
      },
    ]);
  });
});

test('it forgets everything only on a second press, which says how many items go', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.list': { inventory: 'a'.repeat(64), items: [], total: 7, after: null },
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
    'memory.forget': {
      kind: 'forgotten',
      itemIDs: ['item-1'],
      left: {
        inventory: { active: 'b'.repeat(64), retired: 'c'.repeat(64) },
        items: 0,
        startedAtMs: 5,
      },
    },
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const ask = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(ask);

  await rendered.findByText(
    '14 items will go, with every version. That includes every agent’s memories and retired items. Filters and selections don’t apply. Copies in messages, replies, notes and summaries stay. Restoring an older backup can bring it back. Delete older backups to prevent that. The model provider keeps anything nixie already sent it.',
  );

  const before = stub.calls.filter((call) => call.operation === 'memory.forget').length;

  await user.click(rendered.getByRole('button', { name: 'Forget everything for good' }));

  const status = await rendered.findByText('nixie forgot 1 item.');

  expect({
    before,
    status: status.textContent,
    after: stub.calls
      .filter((call) => call.operation === 'memory.forget')
      .map((call) => call.input),
  }).toStrictEqual({
    before: 0,
    status: 'nixie forgot 1 item.',
    after: [
      {
        all: true,
        startedAtMs: null,
        expectedInventory: { active: 'a'.repeat(64), retired: 'a'.repeat(64) },
      },
    ],
  });
});

test('it says how many items went and how many are left when a forget of everything stops halfway', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.list': { inventory: 'a'.repeat(64), items: [], total: 2, after: null },
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
  });

  stub.updateValueByInput('memory.forget', () => {
    stub.updateResult('memory.forget', {
      kind: 'denied',
      actionID: 'action-2',
      reason: { text: 'no forgetting on a Sunday', credits: [] },
    });

    return {
      kind: 'forgotten',
      itemIDs: ['item-1'],
      left: {
        inventory: { active: 'b'.repeat(64), retired: 'c'.repeat(64) },
        items: 3,
        startedAtMs: 5,
      },
    };
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const ask = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(ask);
  await rendered.findByText(/will go, with every version/u);
  await user.click(rendered.getByRole('button', { name: 'Forget everything for good' }));

  const alert = await rendered.findByRole('alert');

  expect({
    text: alert.textContent,
    disabled: rendered
      .getByRole('button', { name: 'Forget everything for good' })
      .getAttribute('aria-disabled'),
    retry: rendered.getByRole('button', { name: 'Count again' }).textContent,
  }).toStrictEqual({
    text: 'The forget did not finish. 1 item forgotten, 3 left. A rule refuses this: no forgetting on a Sunday.',
    disabled: 'true',
    retry: 'Count again',
  });
});

test('it says how far a forget of everything got while it goes on', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.list': { inventory: 'a'.repeat(64), items: [], total: 2, after: null },
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
  });

  stub.updateValueByInput('memory.forget', () => {
    stub.hold('memory.forget');

    return {
      kind: 'forgotten',
      itemIDs: ['item-1'],
      left: {
        inventory: { active: 'b'.repeat(64), retired: 'c'.repeat(64) },
        items: 3,
        startedAtMs: 5,
      },
    };
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const ask = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(ask);
  await rendered.findByText(/will go, with every version/u);
  await user.click(rendered.getByRole('button', { name: 'Forget everything for good' }));

  const line = await rendered.findByText(/^1 item forgotten/u);

  expect(line.textContent).toBe(
    '1 item forgotten, at most 3 left. Keep this page open. The forget stops when you leave it.',
  );
});

test('it stops a forget of everything when you leave the page', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.list': { inventory: 'a'.repeat(64), items: [], total: 2, after: null },
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
  });

  const lefts = [1, 0];

  stub.updateValueByInput('memory.forget', () => ({
    kind: 'forgotten',
    itemIDs: ['item-1'],
    left: {
      inventory: { active: 'b'.repeat(64), retired: 'c'.repeat(64) },
      items: lefts.shift() ?? 0,
      startedAtMs: 5,
    },
  }));

  const gate = stub.hold('memory.forget');

  const queryClient = new QueryClient({ defaultOptions: { mutations: { networkMode: 'always' } } });

  const rendered = renderWithRouter(
    <QueryClientProvider client={queryClient}>
      <MemoryPage onSearch={() => {}} search={{}} />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const ask = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(ask);
  await rendered.findByText(/will go, with every version/u);
  await user.click(rendered.getByRole('button', { name: 'Forget everything for good' }));

  await waitFor(() => {
    expect(queryClient.isMutating()).toBe(1);
  });

  rendered.unmount();
  stub.release('memory.forget');
  gate.resolve();

  await waitFor(() => {
    expect(queryClient.isMutating()).toBe(0);
  });

  expect(
    stub.calls.filter((call) => call.operation === 'memory.forget').map((call) => call.input),
  ).toStrictEqual([
    {
      all: true,
      startedAtMs: null,
      expectedInventory: { active: 'a'.repeat(64), retired: 'a'.repeat(64) },
    },
  ]);
});

test('it holds the ticks still while it forgets the items you ticked', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'topic',
      lines: ['item-1', 'item-2'].map((itemID, index) => ({
        itemID,
        shortID: `m-${String(index + 1)}`,
        agentID: 'agent-1',
        isSystem: false,
        gist: `bean row ${String(index + 1)}`,
        topic: 'Garden',
        subject: 'owner',
        version: 1,
      })),
      total: 2,
      after: null,
    },
  });

  stub.hold('memory.forget');

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const tick = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(tick);
  await user.click(rendered.getByRole('button', { name: 'Selection actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  expect(tick).toBeDisabled();
});

test('it reads each list again once, only after a forget of everything ends', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const lefts = [1, 0];

  ctx.stub.updateValue('memory.list', {
    inventory: 'a'.repeat(64),
    items: [
      { kind: 'item', item: buildMockMemoryItem() },
      {
        kind: 'item',
        item: buildMockMemoryItem({
          itemID: 'item-2',
          shortID: 'm-8',
          agentID: 'agent-1',
          isSystem: false,
          gist: 'orchids',
        }),
      },
    ],
    total: 2,
    after: null,
  });

  ctx.stub.updateValue('memory.recall', { kind: 'topics', topics: [], total: 0, after: null });

  const second = Promise.withResolvers<PromiseWithResolvers<void>>();

  ctx.stub.updateValueByInput('memory.forget', () => {
    second.resolve(ctx.stub.hold('memory.forget'));

    return {
      kind: 'forgotten',
      itemIDs: [lefts.length === 2 ? 'item-1' : 'item-2'],
      left: {
        inventory: { active: 'b'.repeat(64), retired: 'c'.repeat(64) },
        items: lefts.shift() ?? 0,
        startedAtMs: 5,
      },
    };
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <MemoryPage onSearch={() => {}} search={{}} />
    </LiveProvider>,
    { nixie: ctx.nixie, modules: [memoryModule] },
  );

  const collectReads = () =>
    ctx.stub.calls
      .filter((call) => call.operation !== 'memory.forget')
      .map((call) => ({ operation: call.operation, input: call.input }));

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const ask = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(ask);
  await rendered.findByText(/will go, with every version/u);

  const before = collectReads().length;
  const visibleBefore = rendered.getAllByText('fern watering').length;

  await user.click(rendered.getByRole('button', { name: 'Forget everything for good' }));
  await rendered.findByText(/^1 item forgotten/u);

  const gate = await second.promise;

  const pending = ctx.timer.countPending();

  ctx.pushErasedEvent('item-1');

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBeGreaterThan(pending);
  });

  act(() => {
    ctx.timer.advance(burstQuietMs);
  });

  await user.hover(rendered.getByRole('button', { name: 'Keep it' }));

  const during = collectReads().slice(before);
  const visibleDuring = rendered.queryAllByText('fern watering').length;
  const others = rendered.queryAllByText('orchids').length;

  gate.resolve();

  await rendered.findByText('nixie forgot 2 items.');

  await waitFor(() => {
    expect({
      visibleBefore,
      visibleDuring,
      others,
      during,
      after: collectReads().slice(before),
    }).toStrictEqual({
      visibleBefore: 1,
      visibleDuring: 0,
      others: 1,
      during: [],
      after: [
        { operation: 'memory.list', input: { state: 'new' } },
        {
          operation: 'memory.recall',
          input: { topics: true, subjects: ['owner', 'shared'] },
        },
      ],
    });
  });
});

test('it takes an item off its lists once it is forgotten elsewhere', async () => {
  const ctx = setupTest();

  const kept = {
    kind: 'item' as const,
    item: buildMockMemoryItem({
      itemID: 'item-2',
      shortID: 'm-8',
      agentID: 'agent-1',
      isSystem: false,
      gist: 'orchids',
    }),
  };

  ctx.stub.updateValue('memory.list', {
    items: [{ kind: 'item', item: buildMockMemoryItem() }, kept],
    total: 2,
    after: null,
  });

  ctx.stub.updateValue('memory.recall', { kind: 'topics', topics: [], total: 0, after: null });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <MemoryPage onSearch={() => {}} search={{}} />
    </LiveProvider>,
    { nixie: ctx.nixie, modules: [memoryModule] },
  );

  await waitFor(() => {
    expect(rendered.getByText('fern watering')).toBeInTheDocument();
  });

  ctx.stub.updateValue('memory.list', { items: [kept], total: 1, after: null });
  ctx.pushErasedEvent('item-1');

  await waitFor(() => {
    act(() => {
      ctx.timer.advance(burstQuietMs);
    });

    expect(rendered.queryByText('fern watering')).toBeNull();
  });

  expect(rendered.getByText('orchids')).toBeInTheDocument();
});

test('it forgets the items you ticked one by one, and names those a stop left', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'topic',
      lines: ['item-1', 'item-2', 'item-3'].map((itemID, index) => ({
        itemID,
        shortID: `m-${String(index + 1)}`,
        agentID: 'agent-1',
        isSystem: false,
        gist: `bean row ${String(index + 1)}`,
        topic: 'Garden',
        subject: 'owner',
        version: 1,
      })),
      total: 3,
      after: null,
    },
  });

  stub.updateValueByInput('memory.forget', () => {
    stub.updateResult('memory.forget', {
      kind: 'denied',
      actionID: 'action-2',
      reason: { text: 'no forgetting on a Sunday', credits: [] },
    });

    return { kind: 'forgotten', itemIDs: ['item-1'] };
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const first = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(first);
  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-2' }));
  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-3' }));
  await user.click(rendered.getByRole('button', { name: 'Selection actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const alert = await rendered.findByRole('alert');

  expect({
    visible: within(rendered.getByRole('list', { name: 'Topic Garden' }))
      .queryAllByRole('link')
      .map((row) => row.textContent),
    alert: alert.textContent,
    forgets: stub.calls
      .filter((call) => call.operation === 'memory.forget')
      .map((call) => call.input),
  }).toStrictEqual({
    visible: ['bean row 2', 'bean row 3'],
    alert:
      'The forget did not finish. 1 item forgotten, 2 left.bean row 2A rule refuses this: no forgetting on a Sunday.bean row 3',
    forgets: [
      { items: [{ itemID: 'item-1', version: 1, state: 'active' }] },
      { items: [{ itemID: 'item-2', version: 1, state: 'active' }] },
    ],
  });
});

test('it goes on to the next item you ticked when one changed since', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    {
      'memory.recall': {
        kind: 'topic',
        lines: ['item-1', 'item-2'].map((itemID, index) => ({
          itemID,
          shortID: `m-${String(index + 1)}`,
          agentID: 'agent-1',
          isSystem: false,
          gist: `bean row ${String(index + 1)}`,
          topic: 'Garden',
          subject: 'owner',
          version: 1,
        })),
        total: 2,
        after: null,
      },
    },
    {
      'memory.forget': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'stale-items' },
        sentence: 'It changed.',
      },
    },
  );

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const first = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(first);
  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-2' }));
  await user.click(rendered.getByRole('button', { name: 'Selection actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    forgets: stub.calls
      .filter((call) => call.operation === 'memory.forget')
      .map((call) => call.input),
  }).toStrictEqual({
    alert:
      'The forget did not finish. At least 0 items forgotten, at most 2 left.bean row 1It changed.bean row 2It changed.',
    forgets: [
      { items: [{ itemID: 'item-1', version: 1, state: 'active' }] },
      { items: [{ itemID: 'item-2', version: 1, state: 'active' }] },
    ],
  });
});

test('it still names the item a forget left once that item is off the list', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    {
      'memory.recall': {
        kind: 'topic',
        lines: [
          {
            itemID: 'item-1',
            shortID: 'm-1',
            agentID: 'agent-1',
            isSystem: false,
            gist: 'the bean row',
            topic: 'Garden',
            subject: 'owner',
            version: 1,
          },
        ],
        total: 1,
        after: null,
      },
    },
    {
      'memory.forget': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'stale-items' },
        sentence: 'It changed.',
      },
    },
  );

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const tick = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(tick);
  await user.click(rendered.getByRole('button', { name: 'Selection actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  stub.updateValue('memory.recall', { kind: 'topic', lines: [], total: 0, after: null });

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));
  await rendered.findByText('No active item has this topic.');

  expect({
    alert: rendered.queryByRole('alert')?.textContent,
    move: rendered.queryByRole('button', { name: 'Move' }),
  }).toStrictEqual({
    alert:
      'The forget did not finish. At least 0 items forgotten, at most 1 left.the bean rowIt changed.',
    move: null,
  });
});

test('it warns of older backups after you forget everything, and not before', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.list': { inventory: 'a'.repeat(64), items: [], total: 1, after: null },
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
    'memory.forget': {
      kind: 'forgotten',
      itemIDs: ['item-1'],
      left: {
        inventory: { active: 'b'.repeat(64), retired: 'c'.repeat(64) },
        items: 0,
        startedAtMs: 5,
      },
    },
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const ask = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(ask);
  await rendered.findByText(/will go, with every version/u);

  const early = rendered.queryByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  await user.click(rendered.getByRole('button', { name: 'Forget everything for good' }));

  const shown = await rendered.findByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  expect(early).toBeNull();
  expect(shown).toBeInTheDocument();
});

test('it warns of older backups after you forget the items you ticked, and not before', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'topic',
      lines: [
        {
          itemID: 'item-1',
          shortID: 'm-1',
          agentID: 'agent-1',
          isSystem: false,
          gist: 'bean row',
          topic: 'Garden',
          subject: 'owner',
          version: 1,
        },
      ],
      total: 1,
      after: null,
    },
    'memory.forget': { kind: 'forgotten', itemIDs: ['item-1'] },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const box = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(box);
  await user.click(rendered.getByRole('button', { name: 'Selection actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  const early = rendered.queryByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  const question = rendered.getByRole('dialog', { name: 'Forget 1 item for good?' });
  const consequence = within(question).getByText(/^You cannot undo it/u).textContent;

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const shown = await rendered.findByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  expect(early).toBeNull();
  expect(shown).toBeInTheDocument();

  expect(consequence).toBe(
    'You cannot undo it. Copies in messages, replies, notes and summaries stay. Restoring an older backup can bring it back. Delete older backups to prevent that. The model provider keeps anything nixie already sent it.',
  );
});

test('it says of an empty list of unused items only what holds for a store of any age', async () => {
  const stub = buildStubNixie({
    'memory.list-unused': { items: [], total: 0, sinceMs: null, after: null },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'unused' }} />,
    { nixie: stub.nixie },
  );

  const empty = await rendered.findByText(
    'No item in use has gone more than 60 days without coming up.',
  );

  expect(empty).toBeInTheDocument();
});

test('it asks whose the items are before it moves items of more than one kind', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'topic',
      lines: (['shared', 'self'] as const).map((subject) => ({
        itemID: `item-${subject}`,
        shortID: `m-${subject}`,
        agentID: 'agent-1',
        isSystem: false,
        gist: 'bean row',
        topic: 'Garden',
        subject,
        version: 1,
      })),
      total: 2,
      after: null,
    },
    'memory.move-topic': { kind: 'moved', active: 2, retired: 0 },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const first = await rendered.findByRole('checkbox', { name: 'Pick m-shared' });

  await user.click(first);
  await user.click(rendered.getByRole('button', { name: 'Move' }));

  const sharedAlone = rendered.getByRole('option', { name: 'About you both', selected: true });

  await user.click(rendered.getByRole('button', { name: 'Keep them as they are' }));
  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-self' }));
  await user.click(rendered.getByRole('button', { name: 'Move' }));
  await user.type(rendered.getByRole('textbox', { name: 'New topic' }), 'Beds');

  const press = rendered.getByRole('button', { name: 'Move them' });
  const isHeld = press.hasAttribute('disabled');

  await user.selectOptions(rendered.getByRole('combobox', { name: 'Whose it is' }), 'shared');

  expect({
    sharedAlone: sharedAlone.textContent,
    isHeld,
    isHeldAfter: press.hasAttribute('disabled'),
  }).toStrictEqual({
    sharedAlone: 'About you both',
    isHeld: true,
    isHeldAfter: false,
  });
});

test('it forgets the versions that the list showed when you opened the confirmation', async () => {
  const user = userEvent.setup();

  const line = {
    itemID: 'item-1',
    shortID: 'm-1',
    agentID: 'agent-1',
    isSystem: false,
    gist: 'bean row',
    topic: 'Garden',
    subject: 'owner' as const,
    version: 1,
  };

  const stub = buildStubNixie({
    'memory.recall': { kind: 'topic', lines: [line], total: 1, after: null },
    'memory.forget': { kind: 'forgotten', itemIDs: ['item-1'] },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const box = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(box);
  await user.click(rendered.getByRole('button', { name: 'Selection actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  focusManager.setFocused(false);

  onTestFinished(() => {
    focusManager.setFocused(undefined);
  });

  stub.updateValue('memory.recall', {
    kind: 'topic',
    lines: [{ ...line, gist: 'bean row, edited since', version: 2 }],
    total: 1,
    after: null,
  });

  // The page reads again as you come back to it.
  act(() => {
    focusManager.setFocused(true);
  });

  await rendered.findByRole('link', { name: 'bean row, edited since' });
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect(
      stub.calls.filter((call) => call.operation === 'memory.forget').map((call) => call.input),
    ).toStrictEqual([{ items: [{ itemID: 'item-1', version: 1, state: 'active' }] }]);
  });
});

test('it lists an item whose words are damaged to tick, and opens nothing for it', async () => {
  const stub = buildStubNixie({
    'memory.list': {
      items: [
        {
          kind: 'damaged',
          createdAtMs: 1,
          changedAtMs: 1,
          itemID: 'item-1',
          shortID: 'm-1',
          agentID: 'agent-1',
          isSystem: false,
          version: 1,
          state: 'retired',
        },
      ],
      total: 1,
      after: null,
    },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'retired' }} />,
    { nixie: stub.nixie },
  );

  const row = await rendered.findByRole('listitem', { name: 'm-1' });

  expect({
    boxes: within(row).getAllByRole('checkbox').length,
    links: within(row).queryAllByRole('link').length,
  }).toStrictEqual({ boxes: 1, links: 0 });
});

test('it saves no export once this browser is locked', async () => {
  const user = userEvent.setup();
  const lock = buildStubLock();

  const stub = buildStubNixie({
    'memory.list': {
      items: [],
      total: 0,
      after: null,
    },
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
    lock: lock.lock,
  });

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const open = await rendered.findByRole('menuitem', { name: 'Export' });

  await user.click(open);

  const save = rendered.getByRole('button', { name: 'Export' });

  lock.update({ kind: 'covered' });

  await user.click(save);

  const alert = await rendered.findByText(/The export saved nothing/u);

  expect(alert.textContent).toBe(
    'The export saved nothing. This browser locked before it was ready.',
  );
});

test('it saves the export under the day, with what nixie remembers in it', async () => {
  const user = userEvent.setup();
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);
  const saved = spyOn(URL, 'createObjectURL');

  onTestFinished(() => {
    click.mockRestore();
    saved.mockRestore();
  });

  const item = buildMockMemoryItem();

  const stub = buildStubNixie({
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
  });

  stub.updateValueByInput('memory.list', (input) => ({
    items: pickField(input, 'state') === 'active' ? [{ kind: 'item', item }] : [],
    total: 1,
    after: null,
  }));

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const open = await rendered.findByRole('menuitem', { name: 'Export' });

  await user.click(open);

  const save = rendered.getByRole('button', { name: 'Export' });

  await user.click(save);
  await rendered.findByText('nixie saved all of memory as a file.');

  const blob = saved.mock.calls[0]?.[0];

  invariant(blob instanceof Blob);

  const text = await blob.text();

  const file: unknown = JSON.parse(text);

  expect({ links: click.mock.contexts, file }).toStrictEqual({
    links: [expect.objectContaining({ download: 'nixie-memory-2027-01-15.json' })],
    file: {
      exportedAtMs: 1_800_000_000_000,
      active: [{ kind: 'item', item }],
      retired: [],
      forgotten: [],
    },
  });
});

test('it saves nothing and says so when the export fails', async () => {
  const user = userEvent.setup();
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);

  onTestFinished(() => {
    click.mockRestore();
  });

  const stub = buildStubNixie({
    'memory.recall': { kind: 'topics', topics: [], total: 0, after: null },
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: stub.nixie,
  });

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const open = await rendered.findByRole('menuitem', { name: 'Export' });

  await user.click(open);

  const save = rendered.getByRole('button', { name: 'Export' });

  await user.click(save);

  const alert = await rendered.findByText(/The export saved nothing/u);

  expect({ said: alert.textContent, clicks: click.mock.calls.length }).toStrictEqual({
    said: 'The export saved nothing. This nixie runs no feature for this, so nothing changed.',
    clicks: 0,
  });
});

test('it searches for the words you type, without the spaces around them', async () => {
  const user = userEvent.setup();
  const onSearch = mock<(search: MemorySearch) => void>();

  const rendered = renderWithRouter(<MemoryPage onSearch={onSearch} search={{}} />, {
    nixie: buildStubNixie({}).nixie,
  });

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  await user.type(words, ' ferns {Enter}');

  expect(onSearch.mock.calls).toStrictEqual([[{ query: 'ferns' }]]);
});

test('it goes back to the whole of memory when you empty the box and search', async () => {
  const user = userEvent.setup();
  const onSearch = mock<(search: MemorySearch) => void>();

  const stub = buildStubNixie({
    'memory.recall': { kind: 'recalled', items: [], missing: [], after: null },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={onSearch} search={{ query: 'ferns' }} />,
    { nixie: stub.nixie },
  );

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  await user.clear(words);
  await user.click(rendered.getByRole('button', { name: 'Search' }));

  expect(onSearch.mock.calls).toStrictEqual([[{}]]);
});

test("it finds items by your words, and marks nixie's own notes among them", async () => {
  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'recalled',
      items: [
        buildMockMemoryItem(),
        buildMockMemoryItem({
          itemID: 'item-2',
          shortID: 'm-8',
          agentID: 'agent-1',
          isSystem: false,
          subject: 'self',
          gist: 'answers about ferns too long',
        }),
      ],
      missing: [],
      after: null,
    },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ query: 'ferns' }} />,
    { nixie: stub.nixie },
  );

  const matches = await rendered.findByRole('list', { name: 'Matches' });

  expect({
    rows: within(matches)
      .getAllByRole('listitem')
      .map((row) => row.textContent),
    asked: stub.calls.map((call) => call.input),
  }).toStrictEqual({
    rows: [
      expect.stringMatching(/^fern watering.*about you/u),
      expect.stringMatching(/^answers about ferns too long.*nixie's self-note/u),
    ],
    asked: [{ query: 'ferns', limit: 50 }],
  });
});

test.each<[string, MemorySearch, string]>([
  ['a search with no match', { query: 'ferns' }, 'No active item matches.'],
  ['a list with nothing in it', { view: 'retired' }, 'No item is retired.'],
  ['a memory with no topic', {}, 'nixie remembers nothing about you yet.'],
])('it says so for %s', async (_case, search, sentence) => {
  const stub = buildStubNixie({
    'memory.list': {
      items: [],
      total: 0,
      after: null,
    },
  });

  stub.updateValueByInput('memory.recall', (input) =>
    pickField(input, 'topics') === true
      ? { kind: 'topics', topics: [], total: 0, after: null }
      : { kind: 'recalled', items: [], missing: [], after: null },
  );

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={search} />, {
    nixie: stub.nixie,
  });

  const said = await rendered.findByText(sentence);

  expect(said).toBeInTheDocument();
});

test.each<[string, MemorySearch, string]>([
  ['a search', { query: 'ferns' }, 'The search did not finish.'],
  ['a list', { view: 'retired' }, 'The list did not load.'],
  ['an opened item', { view: 'retired', item: 'item-1' }, 'The item did not load.'],
])('it says that %s did not load, and never that nothing is there', async (_case, search, lead) => {
  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={search} />, {
    nixie: buildStubNixie({}).nixie,
  });

  const said = await rendered.findByText((words) => words.startsWith(lead));

  expect(said).toHaveAttribute('role', 'alert');
  expect(rendered.queryByText(/^No |is forgotten, or/u)).toBeNull();
});

test('it shows a forgotten item as a gap with its date, with nothing to open or tick', async () => {
  const stub = buildStubNixie({
    'memory.list': {
      items: [
        {
          kind: 'forgotten',
          itemID: 'item-1',
          shortID: 'm-1',
          agentID: 'agent-1',
          isSystem: false,
          createdAtMs: new Date(2027, 2, 4, 12).getTime(),
          changedAtMs: new Date(2027, 2, 6, 12).getTime(),
        },
      ],
      total: 1,
      after: null,
    },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'forgotten' }} />,
    { nixie: stub.nixie },
  );

  const row = await rendered.findByRole('listitem', { name: 'm-1' });

  const day = new Date(2027, 2, 4).toLocaleDateString(undefined, { dateStyle: 'medium' });

  expect({
    text: row.textContent,
    controls: row.querySelectorAll('a, button, input').length,
  }).toStrictEqual({ text: `Forgottenm-1 · first saved ${day}`, controls: 0 });
});

test('it opens a linked item on its own page, with a link back to the same list', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'memory.list': {
      items: [],
      total: 0,
      after: null,
    },
    'memory.recall': {
      kind: 'recalled',
      items: [buildMockMemoryItem()],
      missing: [],
      after: null,
    },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'retired', item: 'item-1' }} />,
    { nixie: stub.nixie },
  );

  await rendered.findByDisplayValue('Waters the ferns on Mondays');

  expect(rendered.queryByRole('searchbox', { name: 'Words' })).toBeNull();
  expect(rendered.queryByRole('region', { name: 'Retired' })).toBeNull();
  expect(rendered.getByRole('heading', { level: 1, name: 'fern watering' })).toHaveFocus();

  expect(rendered.getByRole('link', { name: 'Back to memory' })).toHaveAttribute(
    'href',
    '/memory?view=retired',
  );
});

test('it says so when the item that a link opens is gone', async () => {
  const stub = buildStubNixie({
    'memory.recall': { kind: 'recalled', items: [], missing: ['item-1'], after: null },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ item: 'item-1', view: 'self' }} />,
    { nixie: stub.nixie },
  );

  const alert = await rendered.findByRole('alert');

  expect(alert.textContent).toBe(
    "This item is forgotten, or nixie can't read its words. Tick it in its list to forget it.",
  );
});

test('it closes an open confirmation when you untick an item, so the item stays', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.recall': {
      kind: 'topic',
      lines: ['item-1', 'item-2'].map((itemID, index) => ({
        itemID,
        shortID: `m-${String(index + 1)}`,
        agentID: 'agent-1',
        isSystem: false,
        gist: `bean row ${String(index + 1)}`,
        topic: 'Garden',
        subject: 'owner',
        version: 1,
      })),
      total: 2,
      after: null,
    },
    'memory.forget': { kind: 'forgotten', itemIDs: ['item-1'] },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ topic: 'Garden' }} />,
    { nixie: stub.nixie },
  );

  const pressForget = async () => {
    await user.click(rendered.getByRole('button', { name: 'Selection actions' }));
    await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));
  };

  const first = await rendered.findByRole('checkbox', { name: 'Pick m-1' });

  await user.click(first);
  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-2' }));

  await pressForget();

  await user.click(rendered.getByRole('checkbox', { name: 'Pick m-2' }));

  const open = rendered.queryAllByRole('button', { name: 'Forget for good' }).length;

  await pressForget();

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect({
      open,
      forgets: stub.calls
        .filter((call) => call.operation === 'memory.forget')
        .map((call) => call.input),
    }).toStrictEqual({
      open: 0,
      forgets: [{ items: [{ itemID: 'item-1', version: 1, state: 'active' }] }],
    });
  });
});

test('it says on each row whose an item is, and that it is system', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'first', name: 'Wren', state: 'active' },
      { agentID: 'second', name: 'Tern', state: 'retired' },
    ],
    defaultAgentID: null,
  });

  ctx.stub.updateValue('memory.list', {
    items: [{ kind: 'item', item: buildMockMemoryItem({ agentID: 'second', isSystem: true }) }],
    after: null,
    total: 1,
  });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: ctx.nixie,
    modules: [agentsModule],
  });

  const list = await rendered.findByRole('list', { name: 'New this week' });
  const row = await within(list).findByRole('listitem', { name: 'm-7' });

  await waitFor(() => {
    expect(row.textContent).toContain('System · Tern (Retired)');
  });
});

test('it asks the lists for the items of the agent you pick', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const onSearch = mock<(search: MemorySearch) => void>();

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'first', name: 'Wren', state: 'active' },
      { agentID: 'second', name: 'Tern', state: 'active' },
    ],
    defaultAgentID: null,
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={onSearch} search={{ whose: 'system' }} />,
    { nixie: ctx.nixie, modules: [agentsModule] },
  );

  await rendered.findByRole('option', { name: 'Tern' });
  await user.selectOptions(rendered.getByRole('combobox', { name: 'Whose' }), 'Tern');

  expect({
    searches: onSearch.mock.calls,
    listed: ctx.stub.calls.filter((call) => call.operation === 'memory.list'),
  }).toStrictEqual({
    searches: [[{ whose: 'second' }]],
    listed: [{ operation: 'memory.list', input: { state: 'new', whose: 'system' } }],
  });
});

test('it makes an opened system item agent level again', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem({ isSystem: true })],
    missing: [],
    after: null,
  });

  ctx.stub.updateValue('memory.mark-system', { itemIDs: ['item-1'] });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ item: 'item-1' }} />,
    { nixie: ctx.nixie },
  );

  const box = await rendered.findByRole('switch', { name: 'Share with all agents' });

  await user.click(box);

  await waitFor(() => {
    expect(ctx.stub.calls).toContainEqual({
      operation: 'memory.mark-system',
      input: { items: [{ itemID: 'item-1', version: 2 }], isSystem: false },
      clientActionID: expect.any(String),
    });
  });
});

test('it keeps the selected owner when changing lists from the phone picker', async () => {
  const user = userEvent.setup();
  const onSearch = mock<(search: MemorySearch) => void>();

  const stub = buildStubNixie({
    'memory.list': { items: [], total: 0, after: null },
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={onSearch} search={{ whose: 'system', view: 'active' }} />,
    { nixie: stub.nixie },
  );

  const picker = await rendered.findByRole('combobox', { name: 'Memory list' });

  await user.selectOptions(picker, 'retired');

  expect(onSearch.mock.calls).toStrictEqual([[{ whose: 'system', view: 'retired' }]]);
});

test('it searches after a pause in typing and keeps whose memories you chose', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const onSearch = mock<(search: MemorySearch) => void>();

  ctx.stub.updateValue('memory.list', { items: [], total: 0, after: null });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={onSearch} search={{ view: 'active', whose: 'system' }} />,
    { nixie: ctx.nixie },
  );

  const box = await rendered.findByRole('searchbox', { name: 'Words' });

  await user.type(box, '  shells  ');

  act(() => {
    ctx.timer.advance(300);
  });

  expect(onSearch.mock.calls).toStrictEqual([[{ query: 'shells', whose: 'system' }]]);
});

test('it keeps selected rows when a later page fails', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    items: [{ kind: 'item', item: buildMockMemoryItem() }],
    total: 2,
    after: 'second',
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'active' }} />,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('checkbox');

  await user.click(row);

  ctx.stub.updateResult('memory.list', { kind: 'stopped', hasBegun: false });

  await user.click(rendered.getByRole('button', { name: 'Show more' }));
  await rendered.findByRole('alert');

  expect(rendered.getByRole('checkbox')).toBeChecked();
});

test('it clears a selection without making changes', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    items: [{ kind: 'item', item: buildMockMemoryItem() }],
    total: 1,
    after: null,
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'active' }} />,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('checkbox');

  await user.click(row);
  await user.click(rendered.getByRole('button', { name: 'Clear selection' }));

  expect({
    selected: rendered.queryByRole('checkbox', { checked: true }),
    writes: ctx.stub.calls.filter((call) => call.clientActionID !== undefined),
  }).toStrictEqual({ selected: null, writes: [] });
});

test('it keeps topics within reach when many memories are new', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    items: Array.from({ length: 12 }, (_, index) => ({
      kind: 'item' as const,
      item: buildMockMemoryItem({
        itemID: `item-${index}`,
        shortID: `m-${index}`,
        gist: `Shelf ${index}`,
      }),
    })),
    total: 12,
    after: null,
  });

  ctx.stub.updateValue('memory.recall', { kind: 'topics', topics: [], total: 0, after: null });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: ctx.nixie,
  });

  const list = await rendered.findByRole('list', { name: 'New this week' });

  const before = within(list).getAllByRole('listitem').length;

  await user.click(rendered.getByRole('button', { name: 'Show more' }));

  expect({ before, after: within(list).getAllByRole('listitem').length }).toStrictEqual({
    before: 9,
    after: 12,
  });
});

test('it lets you cancel forgetting everything with Escape before any change', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    inventory: 'a'.repeat(64),
    items: [],
    total: 2,
    after: null,
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'active', whose: 'system' }} />,
    { nixie: ctx.nixie },
  );

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const open = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(open);
  await rendered.findByText(/will go, with every version/u);
  await user.keyboard('{Escape}');

  expect({
    confirm: rendered.queryByRole('button', { name: 'Forget everything for good' }),
    writes: ctx.stub.calls.filter((call) => call.clientActionID !== undefined),
  }).toStrictEqual({ confirm: null, writes: [] });
});

test('it returns focus to the matching row after closing a linked memory', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem()],
    missing: [],
    after: null,
  });

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: memoryModule,
    path: '/memory?query=fern&item=item-1',
  });

  const close = await rendered.findByRole('link', { name: 'Back to memory' });

  expect(rendered.queryByRole('link', { name: 'fern watering' })).toBeNull();

  await user.click(close);

  const row = await rendered.findByRole('link', { name: 'fern watering' });

  await waitFor(() => {
    expect(row).toHaveFocus();
  });
});

test('it scopes a linked item to the chosen agent and explains a miss', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [],
    missing: ['item-1'],
    after: null,
  });

  ctx.stub.updateValue('memory.list', { items: [], total: 0, after: null });

  const rendered = renderWithRouter(
    <MemoryPage
      onSearch={() => {}}
      search={{ whose: 'agent-4', item: 'item-1', view: 'active' }}
    />,
    { nixie: ctx.nixie },
  );

  const alert = await rendered.findByRole('alert');

  expect({
    input: ctx.stub.calls.find((call) => call.operation === 'memory.recall')?.input,
    reason: alert.textContent,
    edit: rendered.queryByRole('form', { name: 'Edit memory' }),
  }).toStrictEqual({
    input: {
      whose: { agentID: 'agent-4' },
      itemIDs: ['item-1'],
      includeHistory: true,
      includeRetired: true,
    },
    reason:
      'This item isn’t available in this selection. Check Whose or open it from another list.',
    edit: null,
  });
});

test('it keeps a picked row in view when a newer item arrives above it', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const items = Array.from({ length: 9 }, (_, index) => ({
    kind: 'item' as const,
    item: buildMockMemoryItem({ itemID: `item-${index}`, shortID: `m-${index}` }),
  }));

  ctx.stub.updateValue('memory.list', { items, total: 9, after: null });
  ctx.stub.updateValue('memory.recall', { kind: 'topics', topics: [], total: 0, after: null });

  const rendered = renderWithRouter(<MemoryPage onSearch={() => {}} search={{}} />, {
    nixie: ctx.nixie,
  });

  const tick = await rendered.findByRole('checkbox', { name: 'Pick m-8' });

  await user.click(tick);

  focusManager.setFocused(false);

  onTestFinished(() => {
    focusManager.setFocused(undefined);
  });

  ctx.stub.updateValue('memory.list', {
    items: [
      { kind: 'item', item: buildMockMemoryItem({ itemID: 'arrived', shortID: 'm-new' }) },
      ...items,
    ],
    total: 10,
    after: null,
  });

  act(() => {
    focusManager.setFocused(true);
  });

  await rendered.findByRole('checkbox', { name: 'Pick m-new' });

  expect(rendered.getByRole('checkbox', { name: 'Pick m-8' })).toBeChecked();
});

test('it holds a move for review after the selected memory changes without dropping the destination', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    items: [{ kind: 'item', item: buildMockMemoryItem() }],
    total: 1,
    after: null,
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'active' }} />,
    { nixie: ctx.nixie },
  );

  const tick = await rendered.findByRole('checkbox');

  await user.click(tick);
  await user.click(rendered.getByRole('button', { name: 'Move' }));
  await user.type(rendered.getByLabelText('New topic'), 'Pond');

  focusManager.setFocused(false);

  onTestFinished(() => {
    focusManager.setFocused(undefined);
  });

  ctx.stub.updateValue('memory.list', {
    items: [
      {
        kind: 'item',
        item: buildMockMemoryItem({ version: 3, gist: 'New words', topic: 'Plants' }),
      },
    ],
    total: 1,
    after: null,
  });

  act(() => {
    focusManager.setFocused(true);
  });

  await rendered.findByRole('link', { name: 'New words' });

  expect({
    blocked: rendered.getByRole('button', { name: 'Move them' }).hasAttribute('disabled'),
    topic: rendered.getByLabelText('New topic'),
  }).toStrictEqual({ blocked: true, topic: expect.objectContaining({ value: 'Pond' }) });
});

test('it holds the final forget button while a saved count refreshes', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    inventory: 'a'.repeat(64),
    items: [],
    total: 2,
    after: null,
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'active' }} />,
    { nixie: ctx.nixie },
  );

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const open = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(open);
  await rendered.findByText(/will go, with every version/u);
  await user.click(rendered.getByRole('button', { name: 'Keep it' }));

  const gate = ctx.stub.hold('memory.list');

  await user.click(all);
  await user.click(rendered.getByRole('menuitem', { name: 'Forget everything' }));

  const confirm = rendered.getByRole('button', { name: 'Forget everything for good' });
  const disabled = confirm.hasAttribute('disabled');

  gate.resolve();

  expect(disabled).toBe(true);
});

test('it requires a recount after a replacement with the same count', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    items: [],
    total: 1,
    after: null,
    inventory: 'a'.repeat(64),
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'active' }} />,
    { nixie: ctx.nixie },
  );

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const ask = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(ask);
  await rendered.findByText(/will go, with every version/u);

  ctx.stub.updateValue('memory.list', {
    items: [],
    total: 1,
    after: null,
    inventory: 'b'.repeat(64),
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  const recount = await rendered.findByRole('button', { name: 'Count again' });

  expect(rendered.getByRole('button', { name: 'Forget everything for good' })).toBeDisabled();

  await user.click(recount);
  await rendered.findByText(/will go, with every version/u);

  expect(rendered.getByRole('button', { name: 'Forget everything for good' })).toBeEnabled();
});

test('it checks both lists again after the server refuses a stale first write', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    items: [],
    total: 1,
    after: null,
    inventory: 'a'.repeat(64),
  });

  ctx.stub.updateResult('memory.forget', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale-items', message: 'The items changed.' },
    sentence: 'The items changed.',
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'active' }} />,
    { nixie: ctx.nixie },
  );

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const ask = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(ask);
  await rendered.findByText(/will go, with every version/u);
  await user.click(rendered.getByRole('button', { name: 'Forget everything for good' }));

  const recount = await rendered.findByRole('button', { name: 'Count again' });

  expect(rendered.getByRole('button', { name: 'Forget everything for good' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  const before = ctx.stub.calls.length;

  ctx.stub.updateValue('memory.list', {
    items: [],
    total: 2,
    after: null,
    inventory: 'b'.repeat(64),
  });

  await user.click(recount);
  await rendered.findByText(/^4 items will go/u);

  expect(ctx.stub.calls.slice(before).map((call) => call.input)).toStrictEqual([
    { state: 'active', includeInventory: true },
    { state: 'retired', includeInventory: true },
  ]);
});

test('it asks for a recount without guessing how many remain after a concurrent addition', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    inventory: 'a'.repeat(64),
    items: [],
    total: 1,
    after: null,
  });

  ctx.stub.updateValueByInput('memory.forget', () => {
    ctx.stub.updateResult('memory.forget', {
      kind: 'refused',
      actionID: 'action-2',
      refusal: { kind: 'stale-items', message: 'Memory changed.' },
      sentence: 'Memory changed.',
    });

    return {
      kind: 'forgotten',
      itemIDs: ['item-1'],
      left: {
        inventory: { active: 'b'.repeat(64), retired: 'c'.repeat(64) },
        items: 1,
        startedAtMs: 5,
      },
    };
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'active' }} />,
    {
      nixie: ctx.nixie,
    },
  );

  const all = await rendered.findByRole('button', { name: 'All of memory' });

  await user.click(all);

  const ask = await rendered.findByRole('menuitem', { name: 'Forget everything' });

  await user.click(ask);
  await rendered.findByText(/will go, with every version/u);
  await user.click(rendered.getByRole('button', { name: 'Forget everything for good' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('1 item forgotten. Count again');
  expect(alert).not.toHaveTextContent('1 left');
  expect(rendered.getByRole('button', { name: 'Count again' })).toBeEnabled();

  expect(rendered.getByRole('button', { name: 'Forget everything for good' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('it keeps results as the search changes without carrying over a pending memory selection', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem()],
    missing: [],
    after: null,
  });

  const rendered = renderLivePages({
    module: memoryModule,
    path: '/memory?query=fern',
    stub: ctx.stub,
  });

  const link = await rendered.findByText('fern watering');

  const search = rendered.getByRole('searchbox', { name: 'Words' });

  await user.click(rendered.getByRole('checkbox'));

  const gate = ctx.stub.hold('memory.recall');

  await user.type(search, 's{Enter}');

  await waitFor(() => {
    expect(ctx.stub.calls.filter((call) => call.operation === 'memory.recall')).toHaveLength(2);
  });

  expect(link).toBeVisible();
  expect(search).toHaveFocus();
  expect(rendered.queryByRole('checkbox', { checked: true })).toBeNull();

  gate.resolve();

  await rendered.findByText('Items that match “ferns”');

  expect(rendered.queryByRole('checkbox', { checked: true })).toBeNull();
});

test('it keeps the recent list visible while the first search loads', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    items: [{ kind: 'item', item: buildMockMemoryItem() }],
    total: 1,
    after: null,
  });

  ctx.stub.updateValue('memory.recall', { kind: 'topics', topics: [], total: 0, after: null });

  const rendered = renderLivePages({ module: memoryModule, path: '/memory', stub: ctx.stub });

  const link = await rendered.findByText('fern watering');

  const field = rendered.getByRole('searchbox', { name: 'Words' });
  const gate = ctx.stub.hold('memory.recall');

  ctx.stub.updateValue('memory.recall', { kind: 'recalled', items: [], missing: [], after: null });

  await user.type(field, 'toolbox{Enter}');

  await waitFor(() => {
    expect(ctx.stub.calls.at(-1)?.input).toHaveProperty('query', 'toolbox');
  });

  expect(link).toBeVisible();
  expect(field).toHaveFocus();

  gate.resolve();

  await rendered.findByText('No active item matches.');

  expect(link).not.toBeInTheDocument();
});

test('it keeps the last results in reach when a new search fails, until it finds something', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem()],
    missing: [],
    after: null,
  });

  const rendered = renderLivePages({
    module: memoryModule,
    path: '/memory?query=fern',
    stub: ctx.stub,
  });

  const link = await rendered.findByRole('link', { name: 'fern watering' });

  ctx.stub.updateResult('memory.recall', { kind: 'stopped', hasBegun: false });

  await user.type(rendered.getByRole('searchbox', { name: 'Words' }), 's{Enter}');

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(/^The search did not finish\./u);
  expect(alert).toBeVisible();
  expect(rendered.getByRole('link', { name: 'fern watering' })).toBe(link);
  expect(link.closest('[inert], [hidden], [aria-busy=true]')).toBeNull();

  ctx.stub.updateValue('memory.recall', { kind: 'recalled', items: [], missing: [], after: null });

  await user.click(rendered.getByRole('button', { name: 'Try again' }));
  await rendered.findByText('No active item matches.');

  expect(link).not.toBeInTheDocument();
});

test("it takes one agent's items off the page when the read of another agent's fails", async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('memory.list', {
    items: [{ kind: 'item', item: buildMockMemoryItem() }],
    total: 1,
    after: null,
  });

  const rendered = renderLivePages({
    module: memoryModule,
    path: '/memory?view=active&whose=agent-larch',
    stub: ctx.stub,
  });

  const link = await rendered.findByRole('link', { name: 'fern watering' });

  ctx.stub.updateResult('memory.list', { kind: 'stopped', hasBegun: false });

  await act(() => rendered.router.navigate({ to: '/memory?view=active&whose=agent-aspen' }));

  await expect(rendered.findByRole('alert')).resolves.toHaveTextContent(
    /^The list did not load\./u,
  );

  expect(link).not.toBeInTheDocument();
});

test('it returns to the checked row and search after opening a memory with the keyboard', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem()],
    missing: [],
    after: null,
  });

  const rendered = renderLivePages({
    module: memoryModule,
    path: '/memory?query=fern',
    stub: ctx.stub,
  });

  const link = await rendered.findByRole('link', { name: 'fern watering' });

  await user.click(rendered.getByRole('checkbox'));

  link.focus();

  await user.keyboard('{Enter}');
  await rendered.findByRole('textbox', { name: 'Topic' });

  expect(rendered.queryByRole('searchbox')).toBeNull();

  await user.click(rendered.getByRole('link', { name: 'Back to memory' }));

  await waitFor(() => {
    expect(link).toHaveFocus();
  });

  expect(rendered.getByRole('checkbox')).toBeChecked();
  expect(rendered.getByRole('searchbox')).toHaveValue('fern');
});

test('it hides a forgotten fact on return to the list while its replacement read waits', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const item = buildMockMemoryItem();
  const other = buildMockMemoryItem({ itemID: 'item-2', shortID: 'm-9', gist: 'fern pruning' });

  ctx.stub.updateValue('memory.list', {
    items: [
      { kind: 'item', item },
      { kind: 'item', item: other },
    ],
    total: 2,
    after: null,
  });

  ctx.stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [item],
    missing: [],
    after: null,
  });

  ctx.stub.updateValue('memory.forget', { kind: 'forgotten', itemIDs: [item.itemID] });

  const page = renderLivePages({
    module: memoryModule,
    path: '/memory?view=active',
    stub: ctx.stub,
  });

  const link = await page.findByRole('link', { name: item.gist });

  await user.click(link);

  const actions = await page.findByRole('button', { name: 'Memory actions' });

  await user.click(actions);
  await user.click(page.getByRole('menuitem', { name: 'Forget' }));

  const refresh = ctx.stub.hold('memory.list');

  try {
    await user.click(page.getByRole('button', { name: 'Forget for good' }));
    await page.findByText('The item is forgotten.');
    await user.click(page.getByRole('link', { name: 'Back to memory' }));
    await page.findByRole('link', { name: other.gist });

    expect(page.queryByText(item.gist)).toBeNull();
    expect(page.getByRole('searchbox', { name: 'Words' })).toHaveFocus();
  } finally {
    refresh.resolve();
  }
});

test('it keeps the list on screen while another list loads', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.list', {
    items: [{ kind: 'item', item: buildMockMemoryItem() }],
    total: 1,
    after: null,
  });

  const rendered = renderLivePages({
    module: memoryModule,
    path: '/memory?view=active',
    stub: ctx.stub,
  });

  const link = await rendered.findByRole('link', { name: 'fern watering' });

  const gate = ctx.stub.hold('memory.list');

  ctx.stub.updateValue('memory.list', { items: [], total: 0, after: null });

  await user.click(rendered.getByRole('link', { name: 'Retired' }));

  await waitFor(() => {
    expect(ctx.stub.calls.at(-1)?.input).toStrictEqual({ state: 'retired' });
  });

  expect(link).toBeVisible();
  expect(rendered.queryByText('No item is retired.')).toBeNull();

  gate.resolve();

  await rendered.findByText('No item is retired.');

  expect(link).not.toBeInTheDocument();
});

test('it opens a memory at the top and returns to the place in the list', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('memory.recall', {
    kind: 'recalled',
    items: [buildMockMemoryItem()],
    missing: [],
    after: null,
  });

  const rendered = renderLivePages({
    module: memoryModule,
    path: '/memory?query=fern&item=item-1',
    stub: ctx.stub,
  });

  const panel = rendered.container;

  panel.dataset['scrollRestorationId'] = PAGE_SCROLL_ID;

  const close = await rendered.findByRole('link', { name: 'Back to memory' });

  await user.click(close);

  const link = await rendered.findByRole('link', { name: 'fern watering' });

  panel.scrollTop = 640;

  fireEvent.scroll(panel);

  await user.click(link);
  await rendered.findByRole('link', { name: 'Back to memory' });

  const opened = panel.scrollTop;

  await user.click(rendered.getByRole('link', { name: 'Back to memory' }));

  await waitFor(() => {
    expect({ opened, returned: panel.scrollTop }).toStrictEqual({ opened: 0, returned: 640 });
  });
});

test('it keeps the list on screen when reading it again fails', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('memory.list', {
    items: [{ kind: 'item', item: buildMockMemoryItem() }],
    total: 1,
    after: null,
  });

  const rendered = renderWithRouter(
    <MemoryPage onSearch={() => {}} search={{ view: 'active' }} />,
    { nixie: ctx.nixie },
  );

  const link = await rendered.findByRole('link', { name: 'fern watering' });

  ctx.stub.updateResult('memory.list', { kind: 'stopped', hasBegun: false });
  globalThis.dispatchEvent(new Event('visibilitychange'));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(/^The list did not load\./u);
  expect(link).toBeVisible();
  expect(rendered.getByRole('button', { name: 'Try again' })).toBeEnabled();
});
