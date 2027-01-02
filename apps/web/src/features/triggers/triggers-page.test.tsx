import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { triggersModule } from './triggers-module.ts';
import { TriggersPage } from './triggers-page.tsx';

function setupTest(triggers: OutputOf<'threads.list-waits'>) {
  const stub = buildStubNixie({
    'threads.list-waits': triggers,
    'threads.stop-wait': { stopped: true },
  });

  return {
    stub,
    user: userEvent.setup(),
    changes: () => stub.calls.filter((call) => call.clientActionID !== undefined),
    rendered: renderWithRouter(<TriggersPage />, {
      nixie: stub.nixie,
      modules: [triggersModule],
    }),
  };
}

test('it shows when and where a trigger wakes agents without an extra step or a success badge', async () => {
  const ctx = setupTest([
    {
      triggerID: 'trigger-1',
      threadID: 'conversation',
      on: 'time.repeats',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 0,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
      note: 'Water the **tomatoes**.',
      agentID: null,
      setBy: 'Robin',
      waitsFor: 'every Friday at 08:00',
      nextAt: Date.parse('2027-03-12T08:00:00.000Z'),
    },
  ]);

  const row = await ctx.rendered.findByRole('listitem', { name: 'Water the **tomatoes**.' });

  expect(row).toHaveTextContent('every Friday at 08:00');
  expect(row).toHaveTextContent('Wakes all agents in the main conversation');
  expect(row).toHaveTextContent('Set by Robin');
  expect(row).toHaveTextContent('Next');
  expect(row).not.toHaveTextContent('Can fire');
  expect(within(row).getByText(/Set by Robin/u)).toBeVisible();

  expect([...row.querySelectorAll('time')].map((time) => time.dateTime)).toStrictEqual([
    '2027-03-12T08:00:00.000Z',
    '1970-01-01T00:00:00.000Z',
  ]);
});

test('it explains a missed trigger and only stops it after confirmation', async () => {
  const ctx = setupTest([
    {
      triggerID: 'trigger-1',
      threadID: 'conversation',
      on: 'time.at',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 0,
      lastWakeAtMs: null,
      canFire: false,
      broken: 'missed',
      note: null,
      agentID: null,
      setBy: 'Robin',
      waitsFor: 'the kiln time',
      nextAt: null,
    },
  ]);

  const row = await ctx.rendered.findByRole('listitem', { name: 'the kiln time' });

  const menu = within(row).getByRole('button', { name: 'Trigger actions for the kiln time' });

  await ctx.user.click(menu);
  await ctx.user.click(within(row).getByRole('menuitem', { name: 'Stop trigger' }));

  const dialog = ctx.rendered.getByRole('dialog', { name: 'Stop trigger?' });

  expect(within(dialog).getByRole('button', { name: 'Keep trigger' })).toHaveFocus();
  expect(dialog).toHaveTextContent('the kiln time');

  await ctx.user.keyboard('{Escape}');

  expect(menu).toHaveFocus();
  expect(ctx.changes()).toStrictEqual([]);

  await ctx.user.click(menu);
  await ctx.user.click(within(row).getByRole('menuitem', { name: 'Stop trigger' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Stop trigger' }));

  expect({ changes: ctx.changes(), text: row.textContent }).toStrictEqual({
    changes: [
      {
        operation: 'threads.stop-wait',
        input: { triggerID: 'trigger-1' },
        clientActionID: expect.any(String),
      },
    ],
    text: expect.stringContaining('The scheduled time has passed.'),
  });
});

test.each([
  ['match', null, 'nixie can no longer read this condition.'],
  ['source-gone', null, 'The feature that offers this trigger is off.'],
  ['refused', null, 'The thread refused its wake.'],
  [
    null,
    null,
    'It can’t wake anyone. Its source is off, the work that set it was stopped, or no agent there can take it.',
  ],
  [
    null,
    Date.parse('2030-04-02T01:00:00Z'),
    'It can’t wake anyone. Its source is off, the work that set it was stopped, no agent there can take it, or it ends before its next time.',
  ],
] as const)(
  'it says why a trigger broken by %p that ends at %p can’t wake anyone',
  async (broken, until, reason) => {
    const ctx = setupTest([
      {
        triggerID: 'beacon',
        threadID: 'conversation',
        on: 'weather.changed',
        match: {},
        windowMinutes: 0,
        until,
        setAtMs: 0,
        lastWakeAtMs: null,
        canFire: false,
        broken,
        note: 'Check the surf',
        agentID: null,
        setBy: 'Kite',
        waitsFor: 'a change in the surf',
        nextAt: null,
      },
    ]);

    const row = await ctx.rendered.findByRole('listitem', { name: 'Check the surf' });

    expect(within(row).getByText(reason)).toBeVisible();
  },
);

test('it never shows the ID of an agent or a thread it can’t name', async () => {
  const ctx = setupTest([
    {
      triggerID: 'beacon',
      threadID: 'thread-4417',
      on: 'weather.changed',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 0,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
      note: 'Check the surf',
      agentID: 'agent-9052',
      setBy: 'Kite',
      waitsFor: 'a change in the surf',
      nextAt: null,
    },
  ]);

  const row = await ctx.rendered.findByRole('listitem', { name: 'Check the surf' });

  expect(row).toHaveTextContent('Wakes an agent in another thread');
  expect(row).not.toHaveTextContent(/4417|9052/u);
});

test('it moves the focus to the page heading once the trigger it stopped is gone', async () => {
  const ctx = setupTest([
    {
      triggerID: 'beacon',
      threadID: 'conversation',
      on: 'weather.changed',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 0,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
      note: 'Check the surf',
      agentID: null,
      setBy: 'Kite',
      waitsFor: 'a change in the surf',
      nextAt: null,
    },
  ]);

  const menu = await ctx.rendered.findByRole('button', {
    name: 'Trigger actions for Check the surf',
  });

  await ctx.user.click(menu);
  await ctx.user.click(ctx.rendered.getByRole('menuitem', { name: 'Stop trigger' }));

  ctx.stub.updateValue('threads.list-waits', []);

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Stop trigger' }));
  await ctx.rendered.findByText('No trigger is set.');

  await waitFor(() => {
    expect(ctx.rendered.getByRole('heading', { name: 'Triggers' })).toHaveFocus();
  });
});

test('it filters triggers by setter and restores broken triggers when you clear the search', async () => {
  const ctx = setupTest([
    {
      triggerID: 'ridge',
      threadID: 'ridge',
      on: 'time.at',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 0,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
      note: 'Check the weather',
      agentID: 'heron',
      setBy: 'Sandpiper',
      waitsFor: 'the last tide',
      nextAt: null,
    },
    {
      triggerID: 'beacon',
      threadID: 'conversation',
      on: 'weather.changed',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 0,
      lastWakeAtMs: null,
      canFire: false,
      broken: 'source-gone',
      note: 'Check the surf',
      agentID: null,
      setBy: 'Kite',
      waitsFor: 'a change in the surf',
      nextAt: null,
    },
  ]);

  const search = await ctx.rendered.findByRole('searchbox', { name: 'Find a trigger' });

  await ctx.user.type(search, 'sandPiper');

  const matches = ctx.rendered
    .getAllByRole('listitem')
    .map((row) => row.getAttribute('aria-label'));

  await ctx.user.keyboard('{Escape}');

  const restored = ctx.rendered
    .getAllByRole('listitem')
    .map((row) => row.getAttribute('aria-label'));

  expect({ matches, restored }).toStrictEqual({
    matches: ['Check the weather'],
    restored: ['Check the weather', 'Check the surf'],
  });
});

test('it explains the wake interval and labels the device clock for an event trigger', async () => {
  const ctx = setupTest([
    {
      triggerID: 'beacon',
      threadID: 'conversation',
      on: 'weather.changed',
      match: {},
      windowMinutes: 15,
      until: Date.parse('2030-04-02T01:00:00Z'),
      setAtMs: Date.parse('2030-04-01T01:00:00Z'),
      lastWakeAtMs: Date.parse('2030-04-01T03:00:00Z'),
      canFire: true,
      broken: null,
      note: 'Track fog at the coast.',
      agentID: null,
      setBy: 'Kite',
      waitsFor: 'a change in the fog',
      nextAt: null,
    },
  ]);

  const row = await ctx.rendered.findByRole('listitem', { name: 'Track fog at the coast.' });

  expect(within(row).queryByText('Timing details')).toBeNull();
  expect(within(row).getByText('At least 15 minutes between wakes.')).toBeVisible();

  expect({
    times: [...row.querySelectorAll('time')].map((time) => time.dateTime),
    interval: within(row).getByText('At least 15 minutes between wakes.').textContent,
    thread: within(row).queryByRole('link', { name: 'Main conversation' }),
  }).toStrictEqual({
    times: ['2030-04-01T01:00:00.000Z', '2030-04-01T03:00:00.000Z', '2030-04-02T01:00:00.000Z'],
    interval: 'At least 15 minutes between wakes.',
    thread: null,
  });
});

test('it keeps a pending stop and its error in view while the search changes', async () => {
  const trigger = {
    triggerID: 'storm',
    threadID: 'conversation',
    on: 'weather.update',
    match: {},
    windowMinutes: 839_123 / 60_000,
    until: null,
    setAtMs: 0,
    lastWakeAtMs: 1_900_000_000_000,
    canFire: true,
    broken: null,
    note: 'Check for storms',
    agentID: null,
    setBy: 'Aster',
    waitsFor: 'weather',
    nextAt: null,
  } as const;

  const ctx = setupTest([trigger, { ...trigger, triggerID: 'tide', note: 'Check the tide' }]);

  const row = await ctx.rendered.findByRole('listitem', { name: 'Check for storms' });

  const gate = ctx.stub.hold('threads.stop-wait');

  ctx.stub.updateResult('threads.stop-wait', { kind: 'stopped', hasBegun: false });

  await ctx.user.click(
    within(row).getByRole('button', { name: 'Trigger actions for Check for storms' }),
  );

  await ctx.user.click(within(row).getByRole('menuitem', { name: 'Stop trigger' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Stop trigger' }));
  await ctx.user.type(ctx.rendered.getByRole('searchbox', { name: 'Find a trigger' }), 'tide');

  expect(row).toBeVisible();

  gate.resolve();

  await within(row).findByRole('alert');

  expect(row).toBeVisible();
  expect(row).not.toHaveTextContent('Last wake');
  expect(row).toHaveTextContent('13 minutes 59.123 seconds');
});

test('it shows a one-off trigger time once unless its next wake or zone changed', async () => {
  const at = Date.parse('2032-04-20T09:00:00Z');

  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const when = new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  const one = {
    triggerID: 'trigger-8',
    threadID: 'conversation',
    on: 'time.at',
    match: { at },
    windowMinutes: 0,
    until: null,
    setAtMs: 0,
    lastWakeAtMs: null,
    canFire: true,
    broken: null,
    note: 'Check the shed.',
    agentID: null,
    setBy: 'Hawk',
    waitsFor: `once on ${when} (${zone})`,
    nextAt: at,
  } as const;

  const otherZone = zone === 'UTC' ? 'America/Lima' : 'UTC';
  const elsewhere = `once on ${new Date(at).toLocaleString(undefined, { timeZone: otherZone })} (${otherZone})`;

  const ctx = setupTest([
    one,
    { ...one, triggerID: 'trigger-9', note: 'Check the barn.', nextAt: at + 60_000 },
    { ...one, triggerID: 'trigger-10', note: 'Check the rail.', waitsFor: elsewhere },
  ]);

  const shed = await ctx.rendered.findByRole('listitem', { name: one.note });

  const barn = ctx.rendered.getByRole('listitem', { name: 'Check the barn.' });

  expect(shed).not.toHaveTextContent('Waits for once on');
  expect(shed.textContent?.split(when)).toHaveLength(2);
  expect(barn).toHaveTextContent(one.waitsFor);
  expect(barn).toHaveTextContent('Next');

  const rail = ctx.rendered.getByRole('listitem', { name: 'Check the rail.' });

  expect(rail).toHaveTextContent(elsewhere);
  expect(rail).toHaveTextContent('Next');
});
