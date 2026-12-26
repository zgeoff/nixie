import { expect, test } from 'bun:test';
import { act, screen, within } from '@testing-library/react';
import { waitFor } from '@zgeoff/testing';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { render } from '../test-utils/render.tsx';
import { PauseBanner } from './pause-banner.tsx';

function setupTest() {
  const running = { holds: [], failing: [], leftOut: [], refusedPlaces: [] };
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.pause': null,
    'kernel.resume': null,
    'kernel.status': running,
  });

  render(<PauseBanner />, {
    nixie: { ...stub.nixie, now: timer.now, startTimer: timer.startTimer },
  });

  return {
    stub,
    timer,

    // Changes what nixie says of its pause from the next read on.
    updatePause: (isPaused: boolean, reason = 'kernel.paused') => {
      stub.updateValue('kernel.status', {
        ...running,
        holds: isPaused
          ? [
              {
                subject: { type: 'kernel.everything', id: 'everything' },
                reason,
                sinceMs: 1_800_000_000_000,
              },
            ]
          : [],
      });
    },
    press: async (name: string) => {
      const button = await screen.findByRole('button', { name });

      await act(() => {
        button.click();

        return Promise.resolve();
      });
    },

    // The page reads again when you come back to it.
    returnToPage: () =>
      act(() => Promise.resolve(globalThis.dispatchEvent(new Event('visibilitychange')))),
    readPauseIDs: () =>
      stub.calls
        .filter((call) => call.operation === 'kernel.pause')
        .map((call) => call.clientActionID),
  };
}

test('it pauses under a new ID once the page showed the pause whose answer was lost, and you resumed', async () => {
  const ctx = setupTest();

  // nixie pauses, and every answer for a minute is lost
  ctx.stub.loseAnswer('kernel.pause');

  await ctx.press('Pause nixie');

  await waitFor(() => {
    // the next try, and the minute that ends them
    expect(ctx.timer.countPending()).toBe(2);
  });

  ctx.stub.hold('kernel.pause');

  await act(() => {
    ctx.timer.advance(60_000);

    return Promise.resolve();
  });

  await screen.findByRole('alert');

  ctx.stub.release('kernel.pause');
  ctx.updatePause(true);

  await ctx.returnToPage();
  await screen.findByRole('button', { name: 'Resume nixie' });

  ctx.updatePause(false);

  await ctx.press('Resume nixie');

  const before = ctx.readPauseIDs();

  await ctx.press('Pause nixie');

  await waitFor(() => {
    expect(ctx.readPauseIDs()).toHaveLength(before.length + 1);
  });

  expect(ctx.readPauseIDs().at(-1)).not.toBe(before[0]);
});

test.each([
  {
    name: 'Pause nixie',
    isPaused: false,
    operation: 'kernel.pause',
    text: 'The pause did not finish.',
  },
  {
    name: 'Resume nixie',
    isPaused: true,
    operation: 'kernel.resume',
    text: 'The resume did not finish.',
  },
] as const)('it says so when $name fails, and keeps the button', async (row) => {
  const ctx = setupTest();

  ctx.updatePause(row.isPaused);

  await ctx.returnToPage();

  ctx.stub.updateResult(row.operation, { kind: 'stopped', hasBegun: false });

  await ctx.press(row.name);

  const alert = await screen.findByRole('alert');

  expect(alert.textContent).toBe(
    `${row.text} nixie is stopping or has not started. Try again in a moment.`,
  );

  expect(screen.getByRole('button', { name: row.name })).toBeEnabled();
});

test.each([
  [
    'that you paused nixie',
    'kernel.paused',
    /^nixie is paused by you since .+\. No task takes/u,
    0,
  ],
  ['that a restore did', 'kernel.restored', /^nixie is paused by a restore since /u, 1],
])('it says %s and since when, until you resume it', async (_who, reason, text, warnings) => {
  const ctx = setupTest();

  ctx.updatePause(true, reason);

  const banner = await screen.findByRole('region', { name: 'nixie is paused' });

  const status = within(banner).getByRole('status').textContent;

  const warned = within(banner).queryAllByText(
    'Approvals you gave before the restore will be asked again.',
  );

  ctx.updatePause(false);

  await ctx.press('Resume nixie');
  await screen.findByRole('button', { name: 'Pause nixie' });

  expect({ status, warnings: warned.length }).toStrictEqual({
    status: expect.stringMatching(text),
    warnings,
  });

  expect(banner).not.toBeInTheDocument();
});
