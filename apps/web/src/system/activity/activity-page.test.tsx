import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { burstQuietMs } from '../live/create-burst-gatherer.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { pickField } from '../utils/pick-field.ts';
import { ActivityPage } from './activity-page.tsx';

function setupTest() {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          id: 'action-1',
          summary: { sentence: 'Run a program', fields: [] },
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'kernel.result': {
      result: { kind: 'done', actionID: 'action-1', value: { stdout: 'nine\nten' } },
      input: { kind: 'present', value: { program: 'a = 9\n<b>print</b>(a)' } },
    },
  });

  return {
    stub,
    timer,

    // The page of one program, which stands as its record says.
    buildPage: (result: 'asked' | 'preparing') => ({
      records: [
        buildMockActionRecord({
          id: 'action-1',
          summary: { sentence: 'Run a program', fields: [] },
          result,
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    }),
    nixie: {
      ...stub.nixie,
      client: { ...stub.nixie.client, follow: streams.clientFollow },
      startTimer: timer.startTimer,
    },
    user: userEvent.setup(),
    pushEvent: (
      eventKind: string,
      clear: Readonly<Record<string, boolean>> = {},
      id = 'action-1',
    ) => {
      streams.opened[0]?.push({
        kind: 'event',
        event: buildMockWireEvent({
          subject: { type: 'kernel.action', id },
          eventKind,
          clear,
        }),
      });
    },
    countReads: () => stub.calls.filter((call) => call.operation === 'kernel.result').length,
  };
}

test('it says that nothing has happened once a failed read loads again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.activity', { kind: 'stopped', hasBegun: false });

  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.stub.nixie });

  const alert = await rendered.findByRole('alert');

  const failed = {
    text: alert.textContent,
    empty: rendered.queryByText('Nothing has happened yet.'),
  };

  ctx.stub.updateValue('kernel.activity', {
    records: [],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));
  await rendered.findByText('Nothing has happened yet.');

  expect({ failed, after: rendered.queryByRole('alert') }).toStrictEqual({
    failed: {
      text: expect.stringMatching(/^The activity did not load\. nixie is stopping/u),
      empty: null,
    },
    after: null,
  });
});

test('it adds older actions below when you ask for more, until none are left', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        id: 'action-2',
        summary: { sentence: 'Dig a bed', fields: [] },
      }),
    ],
    nextAfterSeq: 3,
    nextBeforeSeq: 2,
    hasMore: true,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.stub.nixie });

  const more = await rendered.findByRole('button', { name: 'Load more' });

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        id: 'action-1',
        summary: { sentence: 'Order seeds', fields: [] },
      }),
    ],
    nextAfterSeq: 2,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  await ctx.user.click(more);
  await rendered.findByText(/Order seeds/u);

  expect({
    rows: rendered.getAllByRole('listitem').map((row) => row.textContent),
    asked: ctx.stub.calls.findLast((call) => call.operation === 'kernel.activity')?.input,
    more: rendered.queryByRole('button', { name: 'Load more' }),
  }).toStrictEqual({
    rows: [expect.stringContaining('Dig a bed'), expect.stringContaining('Order seeds')],
    asked: { beforeSeq: 2, newestFirst: true, limit: 200 },
    more: null,
  });
});

test('it filters all loaded pages by who acted and keeps paging when the first page has no match', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.actors', [
    { id: 'actor-weaver', role: 'assistant', label: 'Weaver' },
  ]);

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({ id: 'action-new', actorID: 'actor-you', operation: 'ferry.check' }),
    ],
    nextAfterSeq: 3,
    nextBeforeSeq: 2,
    hasMore: true,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.stub.nixie });

  await rendered.findByText(/ferry.check/u);

  const weaver = await rendered.findByRole('option', { name: 'Weaver' });

  const filter = rendered.getByRole('combobox', { name: 'Who' });

  await ctx.user.selectOptions(filter, weaver);

  expect(rendered.queryByRole('listitem')).toBeNull();
  expect(rendered.getByText('No matches in the activity loaded so far.')).toBeVisible();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({ id: 'action-old', actorID: 'actor-weaver', operation: 'ferry.book' }),
    ],
    nextAfterSeq: 2,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Load more' }));
  await rendered.findByText(/ferry.book/u);

  expect(rendered.getAllByRole('listitem')).toHaveLength(1);

  await ctx.user.selectOptions(filter, 'Everyone');

  expect(rendered.getAllByRole('listitem')).toHaveLength(2);
});

test('it waits for a pause in typing before searching', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const search = await rendered.findByRole('searchbox', { name: 'Search activity' });

  expect(search).toHaveAttribute('placeholder', 'Search summaries and results');

  const lastInput = () =>
    ctx.stub.calls.findLast((call) => call.operation === 'kernel.activity')?.input;

  await rendered.findByText(/Run a program/u);
  await ctx.user.type(search, '  orchard ');

  expect(lastInput()).not.toHaveProperty('query');

  await act(() => {
    ctx.timer.advance(300);

    return Promise.resolve();
  });

  expect(lastInput()).toHaveProperty('query', 'orchard');
});

test('it cancels a pending search when you clear the filters', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const search = await rendered.findByRole('searchbox', { name: 'Search activity' });

  await rendered.findByText(/Run a program/u);
  await ctx.user.type(search, 'orchard{Enter}');
  await ctx.user.type(search, ' gate');
  await ctx.user.click(rendered.getByRole('button', { name: 'Clear filters' }));

  await act(() => {
    ctx.timer.advance(300);

    return Promise.resolve();
  });

  const all = { newestFirst: true, limit: 200 };

  const inputs = ctx.stub.calls
    .filter((call) => call.operation === 'kernel.activity')
    .map((call) => call.input);

  expect(inputs).toStrictEqual([all, { ...all, query: 'orchard' }, all]);
  expect(search).toHaveValue('');
});

test('it searches unfinished actions on the server and pages past an empty scan', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.stub.nixie });

  await rendered.findByText(/Run a program/u);
  await ctx.user.click(rendered.getByRole('button', { name: 'Still open' }));

  ctx.stub.updateValue('kernel.activity', {
    records: [],
    nextAfterSeq: 5,
    nextBeforeSeq: 4,
    hasMore: true,
    isStoppedEarly: true,
  });

  await ctx.user.type(
    rendered.getByRole('searchbox', { name: 'Search activity' }),
    '  ferry  {Enter}',
  );

  const more = await rendered.findByRole('button', { name: 'Load more' });

  expect(rendered.queryByText('Nothing has happened yet.')).toBeNull();

  await ctx.user.click(more);

  expect(
    ctx.stub.calls.findLast((call) => call.operation === 'kernel.activity')?.input,
  ).toStrictEqual({
    newestFirst: true,
    limit: 200,
    state: 'open',
    query: 'ferry',
    beforeSeq: 4,
  });
});

test('it opens a linked action in the timeline and reads earlier activity from its cursor', async () => {
  const ctx = setupTest();
  const linked = buildMockActionRecord({ summary: { sentence: 'Count seeds', fields: [] } });

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records:
      pickField(input, 'actionID') === linked.id
        ? [linked]
        : [linked, buildMockActionRecord({ id: 'action-2' })],
    nextAfterSeq: 80,
    nextBeforeSeq: 80,
    hasMore: false,
    isStoppedEarly: false,
  }));

  const rendered = renderWithRouter(<ActivityPage actionID={linked.id} />, {
    nixie: ctx.stub.nixie,
    modules: [{ name: 'garden', area: 'Stuff' }],
  });

  const result = await rendered.findByRole('region', { name: 'Result' });

  await rendered.findByRole('button', { name: /garden.water/u });

  expect(result.querySelector('pre')?.textContent).toBe('nine\nten');
  expect(rendered.getAllByRole('listitem')).toHaveLength(2);
  expect(rendered.getByRole('link', { name: 'Latest' })).toHaveAttribute('href', '/activity');
  expect(rendered.queryByRole('link', { name: 'What keeps failing' })).toBeNull();

  expect(
    ctx.stub.calls.filter((call) => call.operation === 'kernel.activity').map((call) => call.input),
  ).toStrictEqual([{ actionID: 'action-1' }, { newestFirst: true, limit: 200, beforeSeq: 80 }]);

  await ctx.user.click(rendered.getByRole('button', { name: 'Still open' }));

  await waitFor(() => {
    expect(
      ctx.stub.calls.findLast((call) => call.operation === 'kernel.activity')?.input,
    ).toStrictEqual({
      newestFirst: true,
      limit: 200,
      state: 'open',
    });
  });

  expect(rendered.queryByRole('region', { name: 'Result' })).toBeNull();
});

test('it keeps the timeline available when the linked action is missing', async () => {
  const ctx = setupTest();

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records: pickField(input, 'actionID') === undefined ? [buildMockActionRecord()] : [],
    nextAfterSeq: 0,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  const rendered = renderWithRouter(<ActivityPage actionID="unavailable" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByText('nixie has no record of this action.');
  await rendered.findByRole('button', { name: /garden.water/u });

  expect(rendered.queryByRole('region', { name: 'Result' })).toBeNull();
});

test('it retries a failed action link without replacing the timeline with an error page', async () => {
  const ctx = setupTest();
  const linked = buildMockActionRecord({ summary: { sentence: 'Sort the seeds', fields: [] } });

  const page = {
    records: [linked],
    nextAfterSeq: 83,
    nextBeforeSeq: 83,
    hasMore: false,
    isStoppedEarly: false,
  };

  ctx.stub.updateValueByInput('kernel.activity', (input) => {
    if (pickField(input, 'actionID') !== undefined) {
      throw new Error('Lost connection');
    }

    return page;
  });

  const rendered = renderWithRouter(<ActivityPage actionID={linked.id} />, {
    nixie: ctx.stub.nixie,
  });

  const toggle = await rendered.findByRole('button', { name: /Sort the seeds/u });

  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(rendered.getByRole('alert')).toHaveTextContent('The action did not load');

  ctx.stub.updateValue('kernel.activity', page);

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));
  await rendered.findByRole('region', { name: 'Result' });

  expect(rendered.queryByRole('alert')).toBeNull();
  expect(rendered.getAllByRole('listitem')).toHaveLength(1);
});

test('it groups consecutive actions by day and reads an action in place', async () => {
  const ctx = setupTest();

  const noon = new Date(2025, 3, 11, 12).getTime();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({ id: 'action-1', atMs: noon }),
      buildMockActionRecord({ id: 'action-2', atMs: noon - 60_000 }),
      buildMockActionRecord({ id: 'action-3', atMs: noon - 86_400_000 }),
    ],
    nextAfterSeq: 3,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.stub.nixie });

  const rows = await rendered.findAllByRole('button', { name: /garden.water/u });

  expect(rendered.getAllByRole('heading', { level: 2 })).toHaveLength(2);
  expect(rows).toHaveLength(3);

  const [first] = rows;

  invariant(first, 'Missing first action');

  await ctx.user.click(first);
  await rendered.findByRole('region', { name: 'Result' });

  expect(rendered.queryByRole('link', { name: 'Open action in new tab' })).toBeNull();
});

test('it requests a calendar day in local time from one midnight to the next', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.stub.nixie });

  await rendered.findByText(/Run a program/u);
  await ctx.user.type(rendered.getByLabelText('Date'), '2026-09-06');

  await waitFor(() => {
    expect(
      ctx.stub.calls.findLast((call) => call.operation === 'kernel.activity')?.input,
    ).toMatchObject({
      fromMs: new Date(2026, 8, 6).getTime(),
      toMs: new Date(2026, 8, 7).getTime(),
    });
  });
});

test('it resets the submitted search, status and person together', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.stub.nixie });

  const search = await rendered.findByRole('searchbox', { name: 'Search activity' });

  const who = rendered.getByRole('combobox', { name: 'Who' });

  await ctx.user.type(search, 'orchard{Enter}');
  await ctx.user.click(rendered.getByRole('button', { name: 'Still open' }));
  await ctx.user.selectOptions(who, 'You');

  const date = rendered.getByLabelText('Date');

  await ctx.user.type(date, '2026-04-06');
  await ctx.user.click(rendered.getByRole('button', { name: 'Clear filters' }));

  expect(who).toHaveValue('');
  expect(date).toHaveValue('');
  expect(search).toHaveValue('');
  expect(rendered.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');

  await rendered.findByText(/Run a program/u);
});

test('it tells a screen reader whether a row is open', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.stub.nixie });

  const row = await rendered.findByRole('button', { name: /Run a program/u });

  const closed = row.getAttribute('aria-expanded');

  await ctx.user.click(row);

  expect({ closed, open: row.getAttribute('aria-expanded') }).toStrictEqual({
    closed: 'false',
    open: 'true',
  });
});

test('it lists a send that nixie gave up on, but may have sent, as maybe sent', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          summary: { sentence: 'Order the bulbs', fields: [] },
          result: 'sent',
          sends: [{ sendID: 'send-1', outcome: 'abandoned', mayHaveGone: true }],
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  const rendered = renderWithRouter(<ActivityPage />, { nixie: stub.nixie });

  const row = await rendered.findByRole('listitem');

  expect(row).toHaveTextContent('Order the bulbs → may have been sent, and no more tries');
});

test('it keeps unnamed records in the details of an action', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        id: 'action-1',
        summary: { sentence: 'Inspect the seed tray', fields: [] },
        cause: [{ type: 'garden.tray', id: 'tray-166' }],
      }),
    ],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('button', { name: /^Inspect the seed tray/u });

  expect(rendered.queryByText(/tray-166/u)).toBeNull();

  await ctx.user.click(row);

  const records = rendered.getByText('Related records');

  expect(records.closest('details')).not.toHaveAttribute('open');

  await ctx.user.click(records);

  expect(rendered.getByText(/tray-166/u)).toBeVisible();
});

test('it names a rule once when the reason names it, and each cause once', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        summary: { sentence: 'Water the beds', fields: [] },
        cause: [
          { type: 'garden.bed', id: 'bed-1' },
          { type: 'garden.visit', id: 'visit-1' },
        ],
        rulings: [
          {
            check: 'new',
            atMs: 1_800_000_000_000,
            phase: 'commit',
            ruling: {
              kind: 'allow',
              reason: {
                text: 'the rule allow-beds allows garden.water',
                credits: [{ item: { type: 'garden.rule', id: 'rule-1' }, version: 1 }],
              },
            },
          },
        ],
      }),
    ],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<ActivityPage />, {
    nixie: ctx.nixie,
    modules: [
      {
        name: 'garden',
        subjects: {
          types: ['garden.bed', 'garden.visit'],
          name: () => Promise.resolve('the bed “Kale”'),
        },
      },
      {
        name: 'rules',
        subjects: {
          types: ['garden.rule'],
          name: () => Promise.resolve('the rule “allow-beds”'),
        },
      },
    ],
  });

  const cause = await rendered.findByText(/for the bed “Kale”/u);

  const action = rendered.getByRole('button', { name: /^Water the beds/u });

  expect(rendered.getByText(/· allowed/u)).toHaveTextContent(/^· allowed$/u);

  await ctx.user.click(action);

  await waitFor(() => {
    expect(rendered.getByText(/allowed:/u)).toHaveTextContent(
      /^· allowed: the rule allow-beds allows garden\.water$/u,
    );
  });

  expect(rendered.getByText('garden.bed bed-1')).toBeInTheDocument();
  expect(rendered.getByText('garden.visit visit-1')).toBeInTheDocument();
  expect(cause).toHaveTextContent(/^· for the bed “Kale”$/u);
});

test('it offers no forget on an open row', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByRole('region', { name: 'Result' });

  expect(rendered.queryByRole('button', { name: 'Tool actions' })).toBeNull();
});

test('it reads what an action was given and returned only once you open its row, and shows it as text', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  const readsBefore = ctx.countReads();

  await ctx.user.click(row);

  const input = await rendered.findByRole('region', { name: 'Input' });

  const result = rendered.getByRole('region', { name: 'Result' });

  expect({
    readsBefore,
    input: input.querySelector('pre')?.textContent,
    result: result.querySelector('pre')?.textContent,
  }).toStrictEqual({
    readsBefore: 0,
    input: 'a = 9\n<b>print</b>(a)',
    result: 'nine\nten',
  });
});

test('it shows the site that a send contacts once you open its row, and no line that the row shows already', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        id: 'action-1',
        summary: {
          sentence: 'Order bulbs for the north bed',
          fields: [
            { label: 'Note', value: 'Leave them by the shed.' },
            { label: 'Contacts', value: 'https://bulbs.garden.test' },
          ],
        },
        result: 'sent',
        sends: [{ sendID: 'send-1', outcome: 'done' }],
      }),
    ],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-1', value: null },
    input: { kind: 'present', value: { note: 'Leave them by the shed.' } },
  });

  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('button', { name: /^Order bulbs/u });

  const shownBefore = rendered.queryByText('https://bulbs.garden.test');

  await ctx.user.click(row);

  const contacts = await rendered.findByText('https://bulbs.garden.test');

  expect({
    shownBefore,
    line: contacts.closest('dl')?.textContent,
    notes: rendered.getAllByText('Leave them by the shed.').length,
  }).toStrictEqual({
    shownBefore: null,
    line: 'Contactshttps://bulbs.garden.test',
    notes: 1,
  });
});

test('it shows no line of a forgotten action, even while the list still holds its words', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        id: 'action-1',
        summary: {
          sentence: 'Order bulbs',
          fields: [{ label: 'Note', value: 'Leave them by the shed.' }],
        },
      }),
    ],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  ctx.stub.updateValue('kernel.result', { result: null, input: { kind: 'forgotten' } });

  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('button', { name: /^Order bulbs/u });

  await ctx.user.click(row);
  await rendered.findByText('This was forgotten.');

  expect(rendered.queryByText('Leave them by the shed.')).toBeNull();
});

test('it drops what a row held once you close it, and reads it again when you open it', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });
  await ctx.user.click(row);

  const gate = ctx.stub.hold('kernel.result');

  await ctx.user.click(row);

  const shownWhileReading = rendered.queryByText('nine', { exact: false });

  gate.resolve();

  await rendered.findByText('nine', { exact: false });

  expect({ shownWhileReading, reads: ctx.countReads() }).toStrictEqual({
    shownWhileReading: null,
    reads: 2,
  });
});

test('it shows the erased input and result when the owner forgets the open action', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'failed',
      actionID: 'action-1',
      reason: 'the record of this action was forgotten',
    },
    input: { kind: 'forgotten' },
  });

  ctx.pushEvent('events.erased');

  await rendered.findByText('Loading…');

  ctx.timer.advance(burstQuietMs);

  await rendered.findByText('This was forgotten.');

  expect(rendered.getByRole('region', { name: 'Result' })).toHaveTextContent(
    'ResultThe record of this action was forgotten.',
  );
});

test('it keeps an open result while a different action is forgotten', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  const before = ctx.countReads();

  ctx.stub.hold('kernel.result');
  ctx.pushEvent('events.erased', {}, 'different');

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBeGreaterThan(0);
  });

  ctx.timer.advance(burstQuietMs);

  expect(rendered.getByText('nine', { exact: false })).toBeVisible();
  expect(ctx.countReads()).toBe(before);
});

test('it hides what an open row held as soon as its action is forgotten, while it reads the row again', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  ctx.stub.hold('kernel.result');
  ctx.pushEvent('events.erased');

  await rendered.findByText('Loading…');

  expect(rendered.queryByText('nine', { exact: false })).not.toBeInTheDocument();
});

test('it drops what a row held when you close it while it reads the row again', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  const opened = ctx.countReads();

  ctx.stub.hold('kernel.result');
  ctx.pushEvent('kernel.action-settled');

  await waitFor(() => {
    expect(ctx.countReads()).toBeGreaterThan(opened);
  });

  await ctx.user.click(row);
  await ctx.user.click(row);

  expect(rendered.getByText('Loading…')).toBeInTheDocument();
  expect(rendered.queryByText('nine', { exact: false })).not.toBeInTheDocument();
});

test('it drops an older erased summary across pages even when the next activity read fails', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    ...ctx.buildPage('asked'),
    records: [
      buildMockActionRecord({ id: 'action-2', summary: { sentence: 'Dig a bed', fields: [] } }),
    ],
    hasMore: true,
    nextBeforeSeq: 2,
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const more = await rendered.findByRole('button', { name: 'Load more' });

  ctx.stub.updateValue('kernel.activity', ctx.buildPage('asked'));

  await ctx.user.click(more);
  await rendered.findByText(/Run a program/u);

  const failed = ctx.stub.hold('kernel.activity');

  ctx.pushEvent('events.erased');

  await waitFor(() => {
    expect(rendered.queryByText(/Run a program/u)).toBeNull();
  });

  ctx.timer.advance(burstQuietMs);
  ctx.timer.advance(1000);
  failed.reject(new Error('the connection dropped'));

  await rendered.findByRole('alert');

  expect(rendered.getAllByRole('listitem')).toHaveLength(2);
  expect(rendered.getByText(/Dig a bed/u)).toBeInTheDocument();
  expect(rendered.queryByText(/Run a program/u)).toBeNull();
});

test('it hides what an open row held when nixie fails to read it again after a forget', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  const failing = ctx.stub.hold('kernel.result');

  ctx.pushEvent('events.erased');

  await rendered.findByText('Loading…');

  ctx.timer.advance(burstQuietMs);
  failing.reject(new Error('the connection dropped'));

  await rendered.findByRole('alert');

  expect(rendered.queryByText('nine', { exact: false })).not.toBeInTheDocument();
});

test('it reads an open row again when an action ends, and never after its own read', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  const opened = ctx.countReads();

  ctx.pushEvent('kernel.action-settled', { routine: true });
  ctx.pushEvent('kernel.action-settled');

  await waitFor(() => {
    expect(ctx.countReads()).toBeGreaterThan(opened);
  });

  expect(ctx.countReads()).toBe(opened + 1);
});

test('it says that an open row has not finished once you approve it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', ctx.buildPage('asked'));

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'asked',
      actionID: 'action-1',
      questionID: 'question-1',
      shortID: 'q1',
      reason: { text: 'the rule ask-first asks', credits: [] },
    },
    input: { kind: 'present', value: { program: 'a = 9' } },
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('It waits for your approval. Answer it in Approvals.');

  ctx.stub.updateValue('kernel.activity', ctx.buildPage('preparing'));
  ctx.pushEvent('kernel.question-answered');

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(rendered.getByRole('region', { name: 'Result' })).toHaveTextContent(
      'ResultThis has not finished.',
    );
  });
});

test('it asks again whether a card waits each time you open a row', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', ctx.buildPage('asked'));

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'asked',
      actionID: 'action-1',
      questionID: 'question-1',
      shortID: 'q1',
      reason: { text: 'the rule ask-first asks', credits: [] },
    },
    input: { kind: 'present', value: { program: 'a = 9' } },
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('It waits for your approval. Answer it in Approvals.');
  await ctx.user.click(row);

  const before = ctx.stub.calls.length;
  const answer = ctx.stub.hold('kernel.activity');

  await ctx.user.click(row);

  // The result of the action, and its record.
  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(before + 2);
  });

  const whileAsking = rendered.queryByText('It waits for your approval.', { exact: false });

  answer.resolve();

  await rendered.findByText('It waits for your approval. Answer it in Approvals.');

  expect(whileAsking).toBeNull();
});

test('it hides an open row at each erase of a burst, and reads it once after the last', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  const before = ctx.countReads();

  for (let count = 0; count < 20; count += 1) {
    ctx.pushEvent('events.erased');
  }

  await rendered.findByText('Loading…');

  const duringBurst = ctx.countReads() - before;

  ctx.timer.advance(burstQuietMs);

  await rendered.findByText('nine', { exact: false });

  expect({ duringBurst, reads: ctx.countReads() - before }).toStrictEqual({
    duringBurst: 0,
    reads: 1,
  });
});

test('it keeps the last activity when a new search fails', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const entry = await rendered.findByText(/Run a program/u);

  ctx.stub.updateResult('kernel.activity', { kind: 'unreachable', operation: 'kernel.activity' });

  await ctx.user.type(
    rendered.getByRole('searchbox', { name: 'Search activity' }),
    'lantern{Enter}',
  );

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(
    'The activity did not load. These are still the earlier results.',
  );

  expect(entry).toBeVisible();
});

test('it keeps the activity in view while a search or a change of status loads', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const entry = await rendered.findByText(/Run a program/u);

  const search = rendered.getByRole('searchbox', { name: 'Search activity' });
  const gate = ctx.stub.hold('kernel.activity');

  await ctx.user.type(search, 'program{Enter}');

  await waitFor(() => {
    expect(ctx.stub.calls.filter((call) => call.operation === 'kernel.activity')).toHaveLength(2);
  });

  expect(entry).toBeVisible();
  expect(search).toHaveFocus();

  await ctx.user.click(rendered.getByRole('button', { name: 'Still open' }));

  expect(entry).toBeVisible();

  expect(rendered.getByRole('list', { name: 'Activity' }).parentElement).toHaveAttribute(
    'aria-busy',
    'true',
  );

  ctx.stub.updateValue('kernel.activity', {
    records: [],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  gate.resolve();

  await rendered.findByText('No matching activity.');

  expect(entry).not.toBeInTheDocument();
});

test('it keeps the activity in view until a chosen day arrives, and says that it is earlier when the day fails', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const entry = await rendered.findByText(/Run a program/u);

  const gate = ctx.stub.hold('kernel.activity');

  ctx.stub.updateResult('kernel.activity', { kind: 'stopped', hasBegun: false });

  await ctx.user.type(rendered.getByLabelText('Date'), '2026-09-06');

  expect(entry).toBeVisible();

  gate.resolve();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(
    'The activity did not load. These are still the earlier results.',
  );

  expect(entry).toBeVisible();
});
