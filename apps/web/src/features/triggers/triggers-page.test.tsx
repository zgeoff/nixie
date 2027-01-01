import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { within } from '@testing-library/react';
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

test('it shows a trigger with its note, whom it wakes, what it waits for, its next time and that it can fire', async () => {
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

  expect(row).toHaveTextContent(
    /Main conversation.*Wakes every agent in its thread · set by Robin.*Waits for every Friday at 08:00 · next at .*Can fire/u,
  );
});

test('it stops a trigger that cannot fire at the first press', async () => {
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

  await ctx.user.click(within(row).getByRole('button', { name: 'Stop' }));

  expect({ changes: ctx.changes(), text: row.textContent }).toStrictEqual({
    changes: [
      {
        operation: 'threads.stop-wait',
        input: { triggerID: 'trigger-1' },
        clientActionID: expect.any(String),
      },
    ],
    text: expect.stringContaining('Cannot fire: its time passed'),
  });
});

test('it filters triggers by setter and restores held triggers when you clear the search', async () => {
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
      triggerID: 'held',
      threadID: null,
      on: null,
      match: null,
      canFire: false,
      heldReason: 'The original agent left.',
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
    restored: ['Check the weather', 'A start from before the upgrade'],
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

  await ctx.user.click(within(row).getByText('Timing details'));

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

  await ctx.user.click(within(row).getByRole('button', { name: 'Stop' }));
  await ctx.user.type(ctx.rendered.getByRole('searchbox', { name: 'Find a trigger' }), 'tide');

  expect(row).toBeVisible();

  gate.resolve();

  await within(row).findByRole('alert');

  expect(row).toBeVisible();

  await ctx.user.click(within(row).getByText('Timing details'));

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
  expect(barn).toHaveTextContent('next at');

  const rail = ctx.rendered.getByRole('listitem', { name: 'Check the rail.' });

  expect(rail).toHaveTextContent(elsewhere);
  expect(rail).toHaveTextContent('next at');
});
