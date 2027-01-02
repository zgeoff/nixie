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
    /Thread conversation.*Wakes every agent in its thread · set by Robin.*Waits for every Friday at 08:00 · next at .*Can fire/u,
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
