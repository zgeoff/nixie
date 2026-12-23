import { expect, test } from 'bun:test';
import { act, screen } from '@testing-library/react';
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
    updatePause: (isPaused: boolean) => {
      stub.updateValue('kernel.status', {
        ...running,
        holds: isPaused
          ? [
              {
                subject: { type: 'kernel.everything', id: 'everything' },
                reason: 'kernel.paused',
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
