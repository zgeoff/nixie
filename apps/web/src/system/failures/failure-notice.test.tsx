import { expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PauseBanner } from '../shell/pause-banner.tsx';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { FailureNotice } from './failure-notice.tsx';

test('it comes once a failure is 10 minutes old, with no new read of nixie, and opens the list', async () => {
  const user = userEvent.setup();
  const timer = buildStubTimer();
  const clock = { nowMs: 540_000 };

  const stub = buildStubNixie({
    'kernel.status': {
      holds: [],
      failing: [{ worker: 'kernel.due', times: 2, sinceMs: 0, reason: 'the disk is full' }],
      leftOut: [],
    },
  });

  const rendered = renderWithRouter(
    <>
      <PauseBanner />
      <FailureNotice />
    </>,
    {
      nixie: { ...stub.nixie, now: () => clock.nowMs, startTimer: timer.startTimer },
      routes: { '/failures': <p>failures page</p> },
    },
  );

  await rendered.findByRole('button', { name: 'Pause nixie' });

  const early = rendered.queryByRole('status');

  clock.nowMs = 600_000;

  act(() => {
    timer.advance(60_000);
  });

  const link = await rendered.findByRole('link', { name: 'See what fails' });

  await user.click(link);
  await rendered.findByText('failures page');

  expect({ early, calls: stub.calls }).toStrictEqual({
    early: null,
    calls: [{ operation: 'kernel.status', input: {} }],
  });
});
