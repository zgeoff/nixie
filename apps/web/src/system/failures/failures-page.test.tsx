import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { FailuresPage } from './failures-page.tsx';

test('it says what each kind of failure means for you', async () => {
  const stub = buildStubNixie({
    'kernel.status': {
      holds: [],
      failing: [
        { worker: 'kernel.due', times: 2, sinceMs: 0, reason: 'the disk is full' },
        {
          worker: 'kernel.sends',
          times: 3,
          sinceMs: 0,
          reason: 'the rules were busy',
          send: { actionID: 'action-1', operation: 'courier.mail' },
        },
        {
          worker: 'garden-beds',
          times: 1,
          sinceMs: 0,
          reason: 'the index is full',
          untilRestart: true,
        },
      ],
      leftOut: [],
    },
  });

  const rendered = render(<FailuresPage />, { nixie: stub.nixie });

  const rows = await rendered.findAllByRole('listitem');

  expect(rows.map((row) => row.textContent)).toStrictEqual([
    expect.stringMatching(
      /^kernel\.due keeps failing since .*1970.*: the disk is full\. nixie keeps trying\.$/u,
    ),
    expect.stringMatching(
      /^courier\.mail is waiting to go out since .*1970.*, because nixie could not check your rules: the rules were busy\. nixie keeps trying\.$/u,
    ),
    expect.stringMatching(
      /^garden-beds stopped at .*1970.*: the index is full\. It misses anything newer until nixie restarts\.$/u,
    ),
  ]);
});

test('it shows a failure and its recovery on an open page, with no reload', async () => {
  const stub = buildStubNixie({ 'kernel.status': { holds: [], failing: [], leftOut: [] } });
  const streams = buildLiveStreams();
  const client = { ...stub.nixie.client, follow: streams.clientFollow };

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <FailuresPage />
    </LiveProvider>,
    { nixie: { ...stub.nixie, client } },
  );

  await rendered.findByText('Nothing keeps failing.');

  await waitFor(() => {
    expect(streams.opened).toHaveLength(1);
  });

  stub.updateValue('kernel.status', {
    holds: [],
    failing: [{ worker: 'kernel.due', times: 2, sinceMs: 0, reason: 'the disk is full' }],
    leftOut: [],
  });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'kernel.worker-failing',
      subject: { type: 'kernel.worker', id: 'worker-1' },
      clear: { worker: 'kernel.due', sinceMs: 0 },
    }),
  });

  const row = await rendered.findByText(/kernel\.due keeps failing/u);

  stub.updateValue('kernel.status', { holds: [], failing: [], leftOut: [] });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      seq: 2,
      eventKind: 'kernel.worker-recovered',
      subject: { type: 'kernel.worker', id: 'worker-1' },
      clear: { worker: 'kernel.due', sinceMs: 0 },
    }),
  });

  await rendered.findByText('Nothing keeps failing.');

  expect(row).not.toBeInTheDocument();
});
