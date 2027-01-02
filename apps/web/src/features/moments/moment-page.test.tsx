import { expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { isRecord } from '@zgeoff/std';
import { burstQuietMs } from '../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import type { WebModule } from '../../system/modules/types.ts';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { reconnectBrowser } from '../../system/test-utils/reconnect-browser.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import type { WireEvent } from '../../system/types.ts';
import { buildMomentsModule } from './build-moments-module.tsx';
import { formatDay } from './format-day.ts';
import { MomentPage } from './moment-page.tsx';
import { buildMockMomentRead } from './test-utils/build-mock-moment-read.ts';

function setupTest() {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'moments.read': buildMockMomentRead(),
    'moments.edit': { version: 2 },
    'moments.note': { version: 2 },
    'moments.remove-reflection': { version: 2 },
    'moments.link': {},
    'moments.unlink': {},
    'moments.forget': {},
    'kernel.forget': {
      erasedEvents: 1,
    },
  });

  const linked = { module: 'memory', type: 'memory.item', to: '/memory' };
  const moments = buildMomentsModule({ memory: linked });
  const memory: WebModule<'memory'> = { name: 'memory' };

  return {
    stub,
    moments,
    user: userEvent.setup(),
    open: (modules: readonly WebModule<string>[] = [moments, memory]) =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <MomentPage memory={linked} momentID="moment-1" />
        </LiveProvider>,
        {
          modules,
          nixie: {
            ...stub.nixie,
            startTimer: timer.startTimer,
            client: { ...stub.nixie.client, follow: streams.clientFollow },
          },
        },
      ),
    timer,

    // tells the page that something changed, as another device's change does
    pushEvent: async (eventKind: string, overrides: Partial<WireEvent> = {}) => {
      await waitFor(() => {
        expect(streams.opened.length).toBeGreaterThan(0);
      });

      act(() => {
        streams.opened[0]?.push({
          kind: 'event',
          event: buildMockWireEvent({
            subject: { type: 'threads.message', id: 'subject-1' },
            eventKind,
            ...overrides,
          }),
        });
      });
    },
    listInputs: (operation: string) =>
      stub.calls.filter((call) => call.operation === operation).map((call) => call.input),
  };
}

test('it shows your note with its date apart from each reflection with its model and date', async () => {
  const ctx = setupTest();
  const reflectedAtMs = Date.UTC(2026, 9, 2, 9);

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      note: { text: 'Still true in winter.', atMs: Date.UTC(2026, 9, 4, 9) },
      reflections: [
        {
          reflectionID: 'r-1',
          model: 'claude-test-4',
          text: 'The order matters.',
          atMs: reflectedAtMs,
        },
      ],
    }),
  );

  const rendered = ctx.open();

  const note = await rendered.findByRole('region', { name: 'Your note' });

  const reflection = rendered.getByRole('listitem', {
    name: `Reflection by claude-test-4, ${formatDay(reflectedAtMs)}`,
  });

  expect(rendered.getByRole('heading', { level: 1 })).toHaveTextContent(
    'How the garden gets watered',
  );

  expect(rendered.getByText('Title by nixie')).toBeInTheDocument();
  expect(note).toHaveTextContent(/Still true in winter\.Written /u);
  expect(note).not.toHaveTextContent('The order matters.');
  expect(reflection).toHaveTextContent('The order matters.');
});

test('it leads with the conversation and keeps the exact words behind the message menu', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      entries: [
        { messageID: 'm', who: 'user', atMs: 1, text: 'Keep the **blue** mug.', isCut: false },
      ],
    }),
  );

  const page = ctx.open();

  const messages = await page.findByRole('list', { name: 'Conversation' });

  const note = page.getByRole('region', { name: 'Your note' });

  expect(messages.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(messages.querySelector('strong strong, p strong')).toHaveTextContent('blue');
  expect(page.queryByRole('button', { name: 'Forget' })).toBeNull();

  await ctx.user.click(within(messages).getByRole('button', { name: 'Message actions' }));
  await ctx.user.click(page.getByRole('menuitem', { name: 'Show original' }));

  expect(messages).toHaveTextContent('Keep the **blue** mug.');
});

test('it shows the conversation in order, and a gap where a message was forgotten', async () => {
  const ctx = setupTest();
  const atMs = Date.UTC(2026, 9, 1, 8);

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      entries: [
        { messageID: 'message-1', who: 'user', atMs, text: 'Which bed first?', isCut: false },
        {
          messageID: 'message-2',
          who: 'assistant',
          sentBy: { thread: 'conversation' },
          atMs,
          text: null,
          isCut: false,
        },
        {
          messageID: 'message-3',
          who: 'others',
          sentBy: { feature: 'garden' },
          atMs,
          text: '<tool-result source="untrusted" fence="f1">\nThe plan is ready\n</tool-result fence="f1">',
          isCut: false,
        },
      ],
    }),
  );

  const rendered = ctx.open();

  const list = await rendered.findByRole('list', { name: 'Conversation' });

  expect(
    within(list)
      .getAllByRole('listitem')
      .map((entry) => entry.textContent),
  ).toStrictEqual([
    expect.toStartWith('YouWhich bed first?'),
    'nixieThis part is gone. It was forgotten, and the moment keeps its place.',
    expect.toStartWith('nixie · gardenThe plan is ready'),
  ]);
});

test('it opens a tool use to the words the moment kept, with a link to its activity', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const toolUse = await rendered.findByRole('button', { name: 'garden.read-beds → done' });

  await ctx.user.click(toolUse);

  expect(toolUse).toHaveAttribute('aria-expanded', 'true');
  expect(rendered.getByRole('region', { name: 'Input' })).toHaveTextContent('Inputbedferns');

  expect(rendered.getByRole('region', { name: 'Result' })).toHaveTextContent(
    'Result{ "moisture": "dry" }',
  );

  expect(rendered.getByRole('link', { name: 'See it in the activity' })).toHaveAttribute(
    'href',
    '/activity?action=action-1',
  );
});

test('it says in words how a kept tool use ended', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      entries: [
        {
          actionID: null,
          name: 'garden.read-beds',
          outcome: 'over-limit',
          atMs: 1,
          input: null,
          result: null,
          isCut: false,
        },
      ],
    }),
  );

  const rendered = ctx.open();

  const toolUse = await rendered.findByRole('button', {
    name: 'garden.read-beds → over its limit, so it did not run',
  });

  expect(toolUse).toBeVisible();
});

test('it says that the moment holds no words of a tool use that was forgotten', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      entries: [
        {
          actionID: 'action-1',
          name: 'garden.read-beds',
          outcome: 'done',
          atMs: 1,
          input: null,
          result: null,
          isCut: false,
        },
      ],
    }),
  );

  const rendered = ctx.open();

  const toolUse = await rendered.findByRole('button', { name: 'garden.read-beds → done' });

  await ctx.user.click(toolUse);

  expect(rendered.getAllByText('The moment holds no words of this.')).toHaveLength(2);
});

test('it shows the kept words of a tool use as they are when nixie cut them short', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      entries: [
        {
          actionID: null,
          name: 'garden.read-beds',
          outcome: null,
          atMs: 1,
          input: '{"bed":"fer',
          result: null,
          isCut: true,
        },
      ],
    }),
  );

  const rendered = ctx.open();

  const toolUse = await rendered.findByRole('button', {
    name: 'garden.read-beds → still running when saved',
  });

  await ctx.user.click(toolUse);

  expect(rendered.getByRole('region', { name: 'Input' })).toHaveTextContent('Input{"bed":"fer');
  expect(rendered.getByText(/Partially shown/u)).toBeVisible();
  expect(rendered.queryByRole('link', { name: 'See it in the activity' })).toBeNull();
});

test('it asks for the rest of a moment again when that page did not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.read', buildMockMomentRead({ next: '7' }));

  const rendered = ctx.open();

  const more = await rendered.findByRole('button', { name: 'Show more' });

  ctx.stub.updateResult('moments.read', { kind: 'unreachable', operation: 'moments.read' });

  await ctx.user.click(more);

  const alert = await rendered.findByRole('alert');

  await ctx.user.click(more);

  await waitFor(() => {
    expect(ctx.listInputs('moments.read')).toStrictEqual([
      { momentID: 'moment-1', include: 'all' },
      { momentID: 'moment-1', include: 'all', after: '7' },
      { momentID: 'moment-1', include: 'all', after: '7' },
    ]);
  });

  expect(alert).toHaveTextContent('The rest of the conversation did not load.');
  expect(rendered.getByText('Which bed gets water first?')).toBeVisible();
  expect(rendered.queryByRole('button', { name: 'Try again' })).toBeNull();
});

test('it shows more of a long moment when you ask', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.read', buildMockMomentRead({ next: '7' }));

  const rendered = ctx.open();

  const more = await rendered.findByRole('button', { name: 'Show more' });

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      entries: [
        { messageID: 'message-9', who: 'user', atMs: 1, text: 'And the roses?', isCut: false },
      ],
    }),
  );

  await ctx.user.click(more);
  await rendered.findByText('And the roses?');

  expect(rendered.getByText('Which bed gets water first?')).toBeInTheDocument();

  expect(ctx.listInputs('moments.read')).toStrictEqual([
    { momentID: 'moment-1', include: 'all' },
    { momentID: 'moment-1', include: 'all', after: '7' },
  ]);
});

test('it renames the moment, which then shows the title as yours', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const rename = await rendered.findByRole('button', { name: 'Rename' });

  await ctx.user.click(rename);

  const field = rendered.getByRole('textbox', { name: 'Title' });

  await ctx.user.clear(field);
  await ctx.user.type(field, 'Watering the ferns');

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({ title: 'Watering the ferns', isTitleYours: true, version: 2 }),
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the title' }));
  await rendered.findByRole('heading', { name: 'Watering the ferns' });

  expect(rendered.queryByText('Title by nixie')).toBeNull();

  expect(ctx.listInputs('moments.edit')).toStrictEqual([
    { momentID: 'moment-1', version: 1, title: 'Watering the ferns' },
  ]);
});

test('it leaves the title as it was when you cancel a rename', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const rename = await rendered.findByRole('button', { name: 'Rename' });

  await ctx.user.click(rename);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Title' }), ' twice a day');
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel' }));

  expect(
    rendered.getByRole('heading', { name: 'How the garden gets watered' }),
  ).toBeInTheDocument();

  expect(ctx.listInputs('moments.edit')).toStrictEqual([]);
});

test('it adds your note to a moment that had none', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox'), 'Still true in winter.');

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({ version: 2, note: { text: 'Still true in winter.', atMs: 1 } }),
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));
  await rendered.findByRole('button', { name: 'Edit the note' });

  expect(rendered.getByRole('region', { name: 'Your note' })).toHaveTextContent(
    'Still true in winter.',
  );

  expect(ctx.listInputs('moments.note')).toStrictEqual([
    { momentID: 'moment-1', version: 1, text: 'Still true in winter.' },
  ]);
});

test('it holds your draft when another device changes the note, until you keep the draft', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox'), 'Still true in winter.');

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({ version: 5, note: { text: 'Only in summer.', atMs: 1 } }),
  );

  await ctx.pushEvent('moments.moment-edited');

  const conflict = await rendered.findByRole('group', { name: 'The moment changed' });

  const save = rendered.getByRole('button', { name: 'Save the note' });
  const isHeld = save.hasAttribute('disabled');

  await ctx.user.click(within(conflict).getByRole('button', { name: 'Keep my draft' }));
  await ctx.user.click(save);

  await waitFor(() => {
    expect(ctx.listInputs('moments.note')).toStrictEqual([
      { momentID: 'moment-1', version: 5, text: 'Still true in winter.' },
    ]);
  });

  expect(isHeld).toBeTrue();
});

test('it replaces your draft with the note another device wrote when you take the latest', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox'), 'Still true in winter.');

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({ version: 5, note: { text: 'Only in summer.', atMs: 1 } }),
  );

  await ctx.pushEvent('moments.moment-edited');

  const latest = await rendered.findByRole('button', { name: 'Take the latest' });

  await ctx.user.click(latest);

  expect(rendered.getByRole('textbox')).toHaveValue('Only in summer.');
  expect(rendered.queryByRole('group', { name: 'The moment changed' })).toBeNull();
});

test('it holds a title you are writing when another device renames the moment', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const rename = await rendered.findByRole('button', { name: 'Rename' });

  await ctx.user.click(rename);

  const title = rendered.getByRole('textbox', { name: 'Title' });

  await ctx.user.clear(title);
  await ctx.user.type(title, 'Ferns first');

  ctx.stub.updateValue('moments.read', buildMockMomentRead({ version: 5, title: 'Roses first' }));

  await ctx.pushEvent('moments.moment-edited');

  const conflict = await rendered.findByRole('group', { name: 'The moment changed' });

  const save = rendered.getByRole('button', { name: 'Save the title' });
  const isHeld = save.hasAttribute('disabled');

  await ctx.user.click(within(conflict).getByRole('button', { name: 'Keep my draft' }));
  await ctx.user.click(save);

  await waitFor(() => {
    expect(ctx.listInputs('moments.edit')).toStrictEqual([
      { momentID: 'moment-1', version: 5, title: 'Ferns first' },
    ]);
  });

  expect(isHeld).toBeTrue();
});

test('it lets your draft go on when another device changes another part of the moment', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox'), 'Still true in winter.');

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({ version: 5, title: 'Watering the ferns' }),
  );

  await ctx.pushEvent('moments.moment-edited');
  await rendered.findByRole('heading', { name: 'Watering the ferns' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));

  await waitFor(() => {
    expect(ctx.listInputs('moments.note')).toStrictEqual([
      { momentID: 'moment-1', version: 5, text: 'Still true in winter.' },
    ]);
  });
});

test('it says why a change did not save, and keeps your words', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('moments.note', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale', version: 2 },
    sentence: 'The moment changed since it was read, so nothing was done.',
  });

  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox'), 'Still true in winter.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));

  await expect(rendered.findByRole('alert')).resolves.toHaveTextContent(
    'The change did not save. The moment changed since it was read, so nothing was done.',
  );

  expect(rendered.getByRole('textbox')).toHaveValue('Still true in winter.');
});

test('it sends a note that got no answer again as the same press', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('moments.note', { kind: 'stopped', hasBegun: false });

  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox'), 'Still true in winter.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));
  await rendered.findByRole('alert');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));

  await waitFor(() => {
    expect(ctx.listInputs('moments.note').length).toBeGreaterThan(1);
  });

  const presses = ctx.stub.calls
    .filter((call) => call.operation === 'moments.note')
    .map((call) => call.clientActionID);

  expect(new Set(presses).size).toBe(1);
});

test('it removes a reflection', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      reflections: [
        { reflectionID: 'r-1', model: 'claude-test-4', text: 'The order matters.', atMs: 1 },
      ],
    }),
  );

  const rendered = ctx.open();

  const actions = await rendered.findByRole('button', { name: /Reflection actions/u });

  await ctx.user.click(actions);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Remove this reflection' }));

  const dialog = within(rendered.getByRole('dialog', { name: 'Remove this reflection?' }));

  expect(dialog.getByRole('button', { name: 'Keep' })).toHaveFocus();
  expect(ctx.listInputs('moments.remove-reflection')).toHaveLength(0);

  const remove = dialog.getByRole('button', { name: 'Remove' });

  ctx.stub.updateValue('moments.read', buildMockMomentRead({ version: 2 }));

  await ctx.user.click(remove);
  await rendered.findByText('No model has reflected on this moment yet.');

  expect(ctx.listInputs('moments.remove-reflection')).toStrictEqual([
    { momentID: 'moment-1', version: 1, reflectionID: 'r-1' },
  ]);
});

test('it links a memory that you pick from a search, and leaves out one already linked', async () => {
  const ctx = setupTest();

  const linked = {
    subject: { type: 'memory.item', id: 'item-1' },
    words: 'Waters the ferns first',
  } as const;

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({ items: [{ ...linked, shortID: 'mem_4k2p' }] }),
  );

  ctx.stub.updateValue('moments.find-items', {
    items: [
      linked,
      { subject: { type: 'memory.item', id: 'item-2' }, words: 'The roses need shade' },
    ],
  });

  const rendered = ctx.open();

  const pick = await rendered.findByRole('button', { name: 'Link a memory' });

  await ctx.user.click(pick);

  await ctx.user.type(
    rendered.getByRole('searchbox', { name: 'Words in the memory' }),
    'garden{Enter}',
  );

  const found = await rendered.findByRole('list', { name: 'Memories found' });

  const names = within(found)
    .getAllByRole('listitem')
    .map((one) => one.getAttribute('aria-label'));

  await ctx.user.click(within(found).getByRole('button', { name: 'Link this memory' }));
  await rendered.findByRole('button', { name: 'Link a memory' });

  expect(names).toStrictEqual(['The roses need shade']);
  expect(ctx.listInputs('moments.find-items')).toStrictEqual([{ query: 'garden' }]);

  expect(ctx.listInputs('moments.link')).toStrictEqual([
    { momentID: 'moment-1', itemID: { type: 'memory.item', id: 'item-2' } },
  ]);
});

test('it takes a memory out of the search once the memory is forgotten', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find-items', {
    items: [{ subject: { type: 'memory.item', id: 'item-2' }, words: 'The roses need shade' }],
  });

  const rendered = ctx.open();

  const pick = await rendered.findByRole('button', { name: 'Link a memory' });

  await ctx.user.click(pick);

  await ctx.user.type(
    rendered.getByRole('searchbox', { name: 'Words in the memory' }),
    'garden{Enter}',
  );

  await rendered.findByText('The roses need shade');

  ctx.stub.updateValue('moments.find-items', { items: [] });

  await ctx.pushEvent('events.erased', { subject: { type: 'memory.item', id: 'item-2' } });

  await waitFor(() => {
    ctx.timer.advance(burstQuietMs);

    expect(rendered.getByText('No other memory matches.')).toBeVisible();
  });

  expect(rendered.queryByText('The roses need shade')).toBeNull();
});

test('it says that a search for a memory failed, and links nothing once you close the search', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const pick = await rendered.findByRole('button', { name: 'Link a memory' });

  await ctx.user.click(pick);
  await ctx.user.type(rendered.getByRole('searchbox', { name: 'Words in the memory' }), 'garden');
  await ctx.user.click(rendered.getByRole('button', { name: 'Search' }));

  const alert = await rendered.findByRole('alert');

  await ctx.user.click(rendered.getByRole('button', { name: 'Close' }));

  expect(alert).toHaveTextContent('The search did not finish.');
  expect(rendered.queryByRole('search', { name: 'Search memory' })).toBeNull();
  expect(rendered.getByRole('button', { name: 'Link a memory' })).toBeVisible();
  expect(ctx.listInputs('moments.link')).toStrictEqual([]);
});

test('it shows a linked memory with its words and a link to it, and removes the link', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      items: [
        {
          subject: { type: 'memory.item', id: 'item-1' },
          shortID: 'mem_4k2p',
          words: 'Waters the ferns first',
        },
        { subject: { type: 'memory.item', id: 'item-2' }, shortID: 'mem_7q3n', words: null },
      ],
    }),
  );

  const rendered = ctx.open();

  const linked = await rendered.findByRole('listitem', { name: 'Waters the ferns first' });

  const damaged = rendered.getByRole('listitem', { name: 'mem_7q3n' }).textContent;

  const href = within(linked)
    .getByRole('link', { name: 'Waters the ferns first' })
    .getAttribute('href');

  await ctx.user.click(within(linked).getByRole('button', { name: 'Remove the link' }));

  const asked = within(rendered.getByRole('dialog', { name: 'Remove this link?' }));
  const before = ctx.listInputs('moments.unlink');

  ctx.stub.updateValue('moments.read', buildMockMomentRead());

  await ctx.user.click(asked.getByRole('button', { name: 'Remove' }));
  await rendered.findByText('No memory links to this moment.');

  expect(before).toStrictEqual([]);
  expect(linked).toHaveTextContent('mem_4k2p');
  expect(damaged).toContain('nixie cannot read this memory.');
  expect(href).toBe('/memory?item=item-1');

  expect(ctx.listInputs('moments.unlink')).toStrictEqual([
    { momentID: 'moment-1', itemID: { type: 'memory.item', id: 'item-1' } },
  ]);
});

test('it leaves the linked memories out of a page whose session has no memory', async () => {
  const ctx = setupTest();
  const rendered = ctx.open([ctx.moments]);

  await rendered.findByRole('heading', { name: 'How the garden gets watered' });

  expect(rendered.queryByRole('region', { name: 'Linked memories' })).toBeNull();
});

test('it shows whole messages and blocks the save when the selected end precedes the start', async () => {
  const ctx = setupTest();
  const text = `${'Sow seeds. '.repeat(25)}Start here.`;

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'message-1', who: 'user', atMs: 1, text: 'Before.', isCut: false },
      { messageID: 'message-2', who: 'assistant', atMs: 2, text: 'After.', isCut: false },
      { messageID: 'message-3', who: 'user', atMs: 3, text, isCut: false },
    ],
    next: null,
  });

  const page = ctx.open();

  const edit = await page.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(edit);

  const dialog = within(page.getByRole('dialog', { name: 'Edit message range' }));

  const message = await dialog.findByText(/Start here\./u);

  await ctx.user.click(
    within(message.closest('li') ?? page.container).getByRole('radio', { name: 'First' }),
  );

  expect(dialog.getByRole('button', { name: 'Save range' })).toBeDisabled();
  expect(dialog.getByRole('alert')).toHaveTextContent('The last message comes before the first.');

  await ctx.user.keyboard('{Escape}');

  expect(ctx.listInputs('moments.edit')).toHaveLength(0);
  expect(edit).toHaveFocus();
});

test('it says that a message in the range has no text, and never guesses that it was forgotten', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'message-1', who: 'user', atMs: 1, text: null, isCut: false }],
    next: null,
  });

  const page = ctx.open();

  const edit = await page.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(edit);

  const dialog = within(page.getByRole('dialog', { name: 'Edit message range' }));

  const words = await dialog.findByText('No text');

  expect(words).toBeInTheDocument();
});

test('it moves the edges to the messages that you mark', async () => {
  const ctx = setupTest();
  const atMs = Date.UTC(2026, 9, 1, 8);

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'message-1', who: 'user', atMs, text: 'Which bed first?', isCut: false },
      { messageID: 'message-2', who: 'assistant', atMs, text: 'The ferns.', isCut: false },
      { messageID: 'message-3', who: 'user', atMs, text: 'And the roses?', isCut: false },
    ],
    next: null,
  });

  const rendered = ctx.open();

  const move = await rendered.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(move);

  const roses = await rendered.findByText('And the roses?');

  const row = roses.closest('li') ?? rendered.container;

  await ctx.user.click(within(row).getByRole('radio', { name: 'Last' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Save range' }));
  await rendered.findByRole('button', { name: 'Edit message range' });

  expect(ctx.listInputs('moments.edit')).toStrictEqual([
    {
      momentID: 'moment-1',
      version: 1,
      first: { type: 'threads.message', id: 'message-1' },
      last: { type: 'threads.message', id: 'message-3' },
    },
  ]);

  expect(ctx.listInputs('threads.read')).toIncludeSameMembers([
    {
      threadID: 'conversation',
      to: atMs,
      newestFirst: true,
      include: ['user', 'assistant', 'others'],
      limit: 10,
    },
    {
      threadID: 'conversation',
      from: atMs,
      include: ['user', 'assistant', 'others'],
      limit: 50,
    },
  ]);
});

test('it marks the edges of a moment whose messages the thread keeps itself', async () => {
  const ctx = setupTest();
  const atMs = Date.UTC(2026, 9, 1, 8);
  const edge = { subject: { type: 'conversation.message', id: 'message-7' }, atMs } as const;

  ctx.stub.updateValue('moments.read', buildMockMomentRead({ first: edge, last: edge }));

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'message-7', who: 'user', atMs, text: 'Which bed?', isCut: false }],
    next: null,
  });

  const rendered = ctx.open();

  const move = await rendered.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(move);

  const first = await rendered.findByRole('radio', { name: 'First' });

  expect(first).toBeChecked();
  expect(rendered.getByRole('radio', { name: 'Last' })).toBeChecked();
});

test('it says in words which messages the range takes in', async () => {
  const ctx = setupTest();
  const atMs = Date.UTC(2026, 9, 1, 8);

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'message-1', who: 'user', atMs, text: 'Which bed first?', isCut: false },
      { messageID: 'message-2', who: 'assistant', atMs, text: 'The ferns.', isCut: false },
      { messageID: 'message-3', who: 'user', atMs, text: 'And the roses?', isCut: false },
    ],
    next: null,
  });

  const rendered = ctx.open();

  const move = await rendered.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(move);

  const picker = await rendered.findByRole('list', { name: 'Messages to pick from' });

  expect(
    within(picker)
      .getAllByRole('listitem')
      .map((row) => row.textContent.includes('In the moment')),
  ).toStrictEqual([true, true, false]);
});

test('it lets you mark a message that a feature sent as an edge, beside your words and those of nixie', async () => {
  const ctx = setupTest();
  const atMs = Date.UTC(2026, 9, 1, 8);

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'message-1', who: 'user', atMs, text: 'Which bed first?', isCut: false },
      { messageID: 'message-2', who: 'assistant', atMs, text: 'I will ask.', isCut: false },
      {
        messageID: 'message-3',
        who: 'others',
        sentBy: { feature: 'garden' },
        atMs,
        text: 'The ferns are dry.',
        isCut: false,
      },
    ],
    next: null,
  });

  const rendered = ctx.open();

  const move = await rendered.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(move);

  const picker = await rendered.findByRole('list', { name: 'Messages to pick from' });

  const rows = within(picker).getAllByRole('listitem');
  const report = rendered.getByText('The ferns are dry.').closest('li') ?? rendered.container;

  await ctx.user.click(within(report).getByRole('radio', { name: 'Last' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Save range' }));
  await rendered.findByRole('button', { name: 'Edit message range' });

  // the stand-in gives both reads the same page, so the order here means nothing
  expect(rows.map((row) => row.textContent)).toIncludeSameMembers([
    expect.stringContaining('Which bed first?'),
    expect.stringContaining('I will ask.'),
    expect.stringContaining('The ferns are dry.'),
  ]);

  expect(ctx.listInputs('moments.edit')).toMatchObject([
    { last: { type: 'threads.message', id: 'message-3' } },
  ]);
});

test('it shows earlier and later messages to pick from when you ask', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'message-1', who: 'user', atMs: 1, text: 'Which bed?', isCut: false }],
    next: 'more',
  });

  const rendered = ctx.open();

  const move = await rendered.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(move);

  const later = await rendered.findByRole('button', { name: 'Show later messages' });

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'message-8', who: 'user', atMs: 9, text: 'Good night', isCut: false }],
    next: null,
  });

  await ctx.user.click(later);
  await rendered.findByText('Good night');

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'message-0', who: 'user', atMs: 0, text: 'Good day', isCut: false }],
    next: null,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Show earlier messages' }));
  await rendered.findByText('Good day');

  const picker = rendered.getByRole('list', { name: 'Messages to pick from' });

  expect(picker.textContent).toMatch(/Good day.*Which bed\?.*Good night/u);
  expect(rendered.queryByRole('button', { name: /^Show (?:earlier|later)/u })).toBeNull();
});

test('it holds the edges you marked when another device moves them', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'message-1', who: 'user', atMs: 1, text: 'Which bed first?', isCut: false },
      { messageID: 'message-3', who: 'user', atMs: 2, text: 'And the roses?', isCut: false },
    ],
    next: null,
  });

  const rendered = ctx.open();

  const move = await rendered.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(move);

  const roses = await rendered.findByText('And the roses?');

  const row = roses.closest('li') ?? rendered.container;

  await ctx.user.click(within(row).getByRole('radio', { name: 'Last' }));

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      version: 2,
      last: { subject: { type: 'threads.message', id: 'message-1' }, atMs: 1 },
    }),
  );

  await ctx.pushEvent('moments.moment-edited');
  await rendered.findByRole('group', { name: 'The moment changed' });

  expect(rendered.getByRole('button', { name: 'Save range' })).toBeDisabled();
  expect(within(row).getByRole('radio', { name: 'Last' })).toBeChecked();
});

test('it marks the edges that another device moved while you have marked none', async () => {
  const ctx = setupTest();
  const moment = buildMockMomentRead();

  const last = {
    messageID: 'message-3',
    who: 'user' as const,
    atMs: Date.UTC(2026, 9, 1, 8, 1),
    text: 'And the roses?',
    isCut: false,
  };

  const messages = [
    ...moment.entries
      .filter((entry) => 'messageID' in entry)
      .map((entry) => ({
        messageID: entry.messageID,
        who: entry.who === 'user' ? ('user' as const) : ('assistant' as const),
        atMs: entry.atMs,
        text: entry.text,
        isCut: entry.isCut,
      })),
    last,
  ];

  ctx.stub.updateValueByInput('threads.read', (input) => ({
    entries: isRecord(input) && 'to' in input ? [] : messages,
    next: null,
  }));

  const rendered = ctx.open();

  const move = await rendered.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(move);

  const roses = await rendered.findByText('And the roses?');

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      version: 2,
      entries: [...moment.entries, last],
      recordCount: 4,
      last: { subject: { type: 'threads.message', id: last.messageID }, atMs: last.atMs },
    }),
  );

  await ctx.pushEvent('moments.moment-edited');

  const row = roses.closest('li') ?? rendered.container;

  await waitFor(() => {
    expect(within(row).getByRole('radio', { name: 'Last' })).toBeChecked();
  });

  expect(rendered.queryByRole('group', { name: 'The moment changed' })).toBeNull();
});

test('it says why nixie refuses the edges you marked, and keeps them marked', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'message-1', who: 'user', atMs: 1, text: 'Which bed first?', isCut: false },
      { messageID: 'message-3', who: 'user', atMs: 2, text: 'And the roses?', isCut: false },
    ],
    next: null,
  });

  ctx.stub.updateResult('moments.edit', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'wrong-order' },
    sentence: 'The last one comes before the first.',
  });

  const rendered = ctx.open();

  const move = await rendered.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(move);

  const roses = await rendered.findByText('And the roses?');

  const row = roses.closest('li') ?? rendered.container;
  const first = within(row).getByRole<HTMLInputElement>('radio', { name: 'First' });

  await ctx.user.click(first);
  await ctx.user.click(rendered.getByRole('button', { name: 'Save range' }));

  const alert = await rendered.findByRole('alert');

  expect({ alert: alert.textContent, isMarked: first.checked }).toStrictEqual({
    alert: expect.stringContaining('The last one comes before the first.'),
    isMarked: true,
  });
});

test('it forgets one message only after you confirm, and refreshes the moment', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const message = await rendered.findByText('Which bed gets water first?');

  const row = message.closest('li') ?? rendered.container;

  await ctx.user.click(within(row).getByRole('button', { name: 'Message actions' }));
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  const asked = rendered.getByRole('dialog', { name: 'Forget this message?' });

  expect(asked).toHaveTextContent(
    'This erases the message text from the original conversation and this moment.',
  );

  expect(asked).not.toHaveTextContent('past conversations stay');

  const before = ctx.listInputs('kernel.forget');

  await ctx.user.click(within(asked).getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect(ctx.listInputs('moments.read').length).toBeGreaterThan(1);
  });

  expect(before).toStrictEqual([]);

  expect(ctx.listInputs('kernel.forget')).toStrictEqual([
    { subject: { type: 'threads.message', id: 'message-1' } },
  ]);
});

test('it shows what a forget of the moment takes, forgets the version it showed, and links back', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.read', buildMockMomentRead({ version: 6 }));

  const rendered = ctx.open();

  const forget = await rendered.findByRole('button', { name: 'Moment actions' });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget this moment' }));

  const asked = rendered.getByRole('dialog', { name: 'Forget this moment?' });

  expect(asked).toHaveTextContent('The original conversation stays intact.');

  await ctx.user.click(within(asked).getByRole('button', { name: 'Forget for good' }));

  await expect(rendered.findByRole('status')).resolves.toHaveTextContent(
    'The moment is forgotten.',
  );

  expect(
    rendered.getByText(
      'Restoring an older backup can bring it back. Delete older backups to prevent that.',
    ),
  ).toBeInTheDocument();

  expect(rendered.getByRole('link', { name: 'Back to the moments' })).toHaveAttribute(
    'href',
    '/moments',
  );

  expect(ctx.listInputs('moments.forget')).toStrictEqual([{ momentID: 'moment-1', version: 6 }]);
});

test('it uses the version on the page without loading the moment again', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const forget = await rendered.findByRole('button', { name: 'Moment actions' });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget this moment' }));

  const confirm = await rendered.findByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  await ctx.user.click(confirm);

  await waitFor(() => {
    expect(ctx.listInputs('moments.forget')).toStrictEqual([{ momentID: 'moment-1', version: 1 }]);
  });

  expect(ctx.listInputs('kernel.forget')).toStrictEqual([]);
});

test('it forgets nothing when the moment changed after you read what goes', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('moments.forget', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale', version: 2 },
    sentence: 'The moment changed since it was read, so nothing was done.',
  });

  const rendered = ctx.open();

  const forget = await rendered.findByRole('button', { name: 'Moment actions' });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget this moment' }));

  const asked = rendered.getByRole('dialog', { name: 'Forget this moment?' });

  expect(asked).toHaveTextContent('The original conversation stays intact.');

  await ctx.user.click(within(asked).getByRole('button', { name: 'Forget for good' }));

  await expect(within(asked).findByRole('alert')).resolves.toHaveTextContent(
    'The forget did not finish. The moment changed since it was read, so nothing was done.',
  );
});

test('it hides the moment once a read finds it forgotten elsewhere', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  await rendered.findByRole('heading', { name: 'How the garden gets watered' });

  ctx.stub.updateResult('moments.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
    sentence: 'There is no moment with that ID.',
  });

  await ctx.pushEvent('events.erased', {
    subject: { type: 'moments.moment', id: 'moment-1' },
    references: [{ role: 'erases', target: { type: 'events.event', id: 'event-1' } }],
    clear: { count: 1, target: 'subject' },
  });

  await waitFor(() => {
    act(() => {
      ctx.timer.advance(burstQuietMs);
    });

    expect(rendered.getByRole('alert')).toHaveTextContent(
      'No moment has this ID. It may be forgotten.',
    );
  });

  expect(rendered.queryByRole('heading', { name: 'How the garden gets watered' })).toBeNull();
});

test('it keeps the note you write, and reads the moment again from the dialog, after a failed save', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);

  const box = rendered.getByRole('textbox', { name: 'Why this moment matters, in your words' });

  await ctx.user.type(box, 'Pack the red notebook.');

  ctx.stub.updateResult('moments.note', { kind: 'unreachable', operation: 'moments.note' });

  ctx.stub.updateResult('moments.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'damaged' },
    sentence: 'nixie cannot read the moment. It can still be forgotten.',
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));

  const note = within(rendered.getByRole('dialog', { name: 'Your note' }));

  await note.findByText(/^The moment did not load\./u);

  ctx.stub.updateValue('moments.read', buildMockMomentRead());

  await ctx.user.click(note.getByRole('button', { name: 'Try again' }));

  await waitFor(() => {
    expect(rendered.queryByText(/^The moment did not load\./u)).toBeNull();
  });

  expect(box).toBeVisible();
  expect(box).toHaveValue('Pack the red notebook.');
});

test('it still offers to forget a moment that nixie cannot read', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('moments.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'damaged' },
    sentence: 'nixie cannot read the moment. It can still be forgotten.',
  });

  const rendered = ctx.open();

  await expect(
    rendered.findByRole('button', { name: 'Moment actions' }),
  ).resolves.toBeInTheDocument();
});

test('it marks the moment system', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.mark-system', { momentIDs: ['moment-1'] });

  const rendered = ctx.open();

  const box = await rendered.findByRole('switch', { name: 'Share with all agents' });

  await ctx.user.click(box);

  await waitFor(() => {
    expect(ctx.stub.calls).toContainEqual({
      operation: 'moments.mark-system',
      input: { items: [{ momentID: 'moment-1', version: 1 }], isSystem: true },
      clientActionID: expect.any(String),
    });
  });
});

test('it puts focus in your note when you start writing', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);

  expect(
    rendered.getByRole('textbox', { name: 'Why this moment matters, in your words' }),
  ).toHaveFocus();
});

test('it lets you retry a moment that did not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('moments.read', { kind: 'unreachable', operation: 'moments.read' });

  const rendered = ctx.open();

  const retry = await rendered.findByRole('button', { name: 'Try again' });

  ctx.stub.updateValue('moments.read', buildMockMomentRead());

  await ctx.user.click(retry);

  const heading = await rendered.findByRole('heading', { level: 1 });

  expect(heading).toHaveTextContent('How the garden gets watered');
});

test('it searches memories while you type and hides the old results when you clear', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find-items', {
    items: [{ subject: { type: 'memory.item', id: 'item-1' }, words: 'Use a long brush.' }],
  });

  const rendered = ctx.open();

  const link = await rendered.findByRole('button', { name: 'Link a memory' });

  await ctx.user.click(link);

  const words = rendered.getByRole('searchbox', { name: 'Words in the memory' });

  await ctx.user.type(words, 'brush');

  act(() => {
    ctx.timer.advance(300);
  });

  await rendered.findByText('Use a long brush.');
  await ctx.user.clear(words);

  expect(rendered.queryByText('Use a long brush.')).toBeNull();
  expect(ctx.listInputs('moments.find-items')).toStrictEqual([{ query: 'brush' }]);
});

test.each(['earlier', 'later'])(
  'it retries the %s page without replacing the messages already loaded',
  async (direction) => {
    const ctx = setupTest();

    ctx.stub.updateValue('threads.read', {
      entries: [{ messageID: 'message-1', who: 'user', atMs: 1, text: 'Which bed?', isCut: false }],
      next: 'more',
    });

    const rendered = ctx.open();

    const move = await rendered.findByRole('button', { name: 'Edit message range' });

    await ctx.user.click(move);

    const more = await rendered.findByRole('button', { name: `Show ${direction} messages` });

    ctx.stub.updateResult('threads.read', { kind: 'unreachable', operation: 'threads.read' });

    await ctx.user.click(more);

    const alert = await rendered.findByRole('alert');

    ctx.stub.updateValue('threads.read', {
      entries: [{ messageID: 'message-4', who: 'user', atMs: 4, text: 'The herbs.', isCut: false }],
      next: null,
    });

    await ctx.user.click(rendered.getByRole('button', { name: `Show ${direction} messages` }));
    await rendered.findByText('The herbs.');

    expect(alert).toHaveTextContent('These messages did not load.');
    expect(ctx.listInputs('threads.read').at(-1)).toMatchObject({ after: 'more' });
    expect(rendered.getByText('Which bed?')).toBeVisible();
  },
);

test('it keeps the old matches still but never links one while searching for another memory', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find-items', {
    items: [{ subject: { type: 'memory.item', id: 'item-1' }, words: 'A mug on the shelf.' }],
  });

  const page = ctx.open();

  const add = await page.findByRole('button', { name: 'Link a memory' });

  await ctx.user.click(add);

  const dialog = within(page.getByRole('dialog', { name: 'Link a memory' }));
  const field = dialog.getByRole('searchbox', { name: 'Words in the memory' });

  expect(field).toHaveFocus();

  await ctx.user.type(field, 'mug{Enter}');

  const pick = await dialog.findByRole('button', { name: 'Link this memory' });

  const gate = ctx.stub.hold('moments.find-items');

  ctx.stub.updateValue('moments.find-items', { items: [] });

  await ctx.user.type(field, 's{Enter}');

  await waitFor(() => {
    expect(ctx.listInputs('moments.find-items')).toHaveLength(2);
  });

  expect(pick).toBeVisible();
  expect(pick).toBeDisabled();

  gate.resolve();

  await dialog.findByText('No other memory matches.');

  expect(dialog.queryByText('A mug on the shelf.')).toBeNull();
  expect(ctx.listInputs('moments.link')).toHaveLength(0);
});

test('it keeps the last memories, with none to link, when a new search fails, until one is forgotten', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find-items', {
    items: [{ subject: { type: 'memory.item', id: 'item-1' }, words: 'A mug on the shelf.' }],
  });

  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Link a memory' });

  await ctx.user.click(add);

  const field = rendered.getByRole('searchbox', { name: 'Words in the memory' });

  await ctx.user.type(field, 'mug{Enter}');

  const memory = await rendered.findByText('A mug on the shelf.');

  ctx.stub.updateResult('moments.find-items', {
    kind: 'unreachable',
    operation: 'moments.find-items',
  });

  await ctx.user.type(field, 's{Enter}');
  await rendered.findByText(/^The search did not finish\./u);

  expect(memory).toBeVisible();
  expect(rendered.getByRole('button', { name: 'Link this memory' })).toBeDisabled();

  await ctx.pushEvent('events.erased', { subject: { type: 'memory.item', id: 'item-1' } });

  await waitFor(() => {
    ctx.timer.advance(burstQuietMs);

    expect(rendered.queryByText('A mug on the shelf.')).toBeNull();
    expect(rendered.getByText(/^The search did not finish\./u)).toBeVisible();
  });
});

test('it keeps a failed link visible after the memory search changes', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find-items', {
    items: [{ subject: { type: 'memory.item', id: 'rose' }, words: 'Water the roses.' }],
  });

  ctx.stub.updateResult('moments.link', { kind: 'unreachable', operation: 'moments.link' });

  const gate = ctx.stub.hold('moments.link');
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Link a memory' });

  await ctx.user.click(add);

  const words = rendered.getByRole('searchbox', { name: 'Words in the memory' });

  await ctx.user.type(words, 'rose{Enter}');

  const link = await rendered.findByRole('button', { name: 'Link this memory' });

  await ctx.user.click(link);
  await ctx.user.clear(words);

  gate.resolve();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The change did not save.');
  expect(rendered.queryByText('Water the roses.')).toBeNull();
});

test.each([
  {
    title: 'keeps the memories it found when the same search fails again',
    eventKind: 'garden.watered',
    shown: 1,
  },
  {
    title: 'drops the memories it found when the read after a forget fails',
    eventKind: 'events.erased',
    shown: 0,
  },
])('it $title', async (row) => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find-items', {
    items: [{ subject: { type: 'memory.item', id: 'item-2' }, words: 'The roses need shade' }],
  });

  const rendered = ctx.open();

  const pick = await rendered.findByRole('button', { name: 'Link a memory' });

  await ctx.user.click(pick);

  await ctx.user.type(
    rendered.getByRole('searchbox', { name: 'Words in the memory' }),
    'garden{Enter}',
  );

  await rendered.findByText('The roses need shade');

  ctx.stub.updateResult('moments.find-items', {
    kind: 'unreachable',
    operation: 'moments.find-items',
  });

  await ctx.pushEvent(row.eventKind, {
    subject: { type: 'memory.item', id: 'item-2' },
  });

  await waitFor(() => {
    ctx.timer.advance(burstQuietMs);

    reconnectBrowser();

    expect(rendered.getByText(/^The search did not finish\./u)).toBeVisible();
  });

  expect(rendered.queryAllByText('The roses need shade')).toHaveLength(row.shown);
});

test('it shows a kept message of a feature in the words that the feature has for you', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      entries: [
        {
          messageID: 'message-1',
          who: 'others',
          sentBy: { feature: 'beehive' },
          atMs: 1,
          text: 'hive hve_1 is full',
          isCut: false,
        },
      ],
    }),
  );

  const rendered = ctx.open([
    ctx.moments,
    { name: 'memory' },
    { name: 'beehive', describeMessage: () => 'The hive is full.' },
  ]);

  const words = await rendered.findByText('The hive is full.');

  expect(words).toBeVisible();
  expect(rendered.queryByText('hive hve_1 is full')).toBeNull();
});

test('it names each agent, and words what a feature sent, in the messages to pick from', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('threads.read', {
    entries: [
      {
        messageID: 'message-1',
        who: 'assistant',
        sentBy: { agentID: 'agent-moss' },
        atMs: 1,
        text: 'I watered the ferns.',
        isCut: false,
      },
      {
        messageID: 'message-2',
        who: 'others',
        sentBy: { feature: 'beehive' },
        atMs: 2,
        text: 'hive hve_1 is full',
        isCut: false,
      },
    ],
    next: null,
  });

  const rendered = ctx.open([
    ctx.moments,
    { name: 'memory' },
    { name: 'beehive', describeMessage: () => 'The hive is full.' },
    {
      name: 'agents',
      useThreadAgents: () => ({
        agents: [
          { agentID: 'agent-fern', name: 'Fern', state: 'active' },
          { agentID: 'agent-moss', name: 'Moss', state: 'active' },
        ],
        isError: false,
        refetch: () => {},
      }),
    },
  ]);

  const edit = await rendered.findByRole('button', { name: 'Edit message range' });

  await ctx.user.click(edit);

  const picker = await rendered.findByRole('list', { name: 'Messages to pick from' });

  expect(within(picker).getByText('Moss')).toBeVisible();
  expect(within(picker).getByText('The hive is full.')).toBeVisible();
  expect(within(picker).queryByText('hive hve_1 is full')).toBeNull();
});
