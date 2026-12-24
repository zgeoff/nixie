import { expect, test } from 'bun:test';
import { act, waitForElementToBeRemoved, within } from '@testing-library/react';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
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
      refusedPlaces: [],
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

test('it shows the latest reason of a worker within a minute, though no event tells of it', async () => {
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.status': {
      holds: [],
      failing: [{ worker: 'kernel.due', times: 2, sinceMs: 0, reason: 'the disk is full' }],
      leftOut: [],
      refusedPlaces: [],
    },
  });

  const rendered = render(<FailuresPage />, {
    nixie: { ...stub.nixie, startTimer: timer.startTimer },
  });

  await rendered.findByText(/the disk is full/u);

  stub.updateValue('kernel.status', {
    holds: [],
    failing: [{ worker: 'kernel.due', times: 3, sinceMs: 0, reason: 'the key is lost' }],
    leftOut: [],
    refusedPlaces: [],
  });

  act(() => {
    timer.advance(60_000);
  });

  const row = await rendered.findByText(/the key is lost/u);

  expect(row).not.toHaveTextContent('the disk is full');
});

test('it lists each refused place on one line, apart from what fails, with the work it stopped', async () => {
  const stub = buildStubNixie({
    'kernel.status': {
      holds: [],
      failing: [],
      leftOut: [],
      refusedPlaces: [
        {
          work: 'courier.poll',
          origin: 'https://north.example',
          reason: 'no rule covers it',
          sinceMs: 0,
        },
        {
          work: 'ferry.listen',
          origin: 'https://south.example',
          reason: 'the rules gave no answer',
          sinceMs: 0,
        },
      ],
    },
  });

  const rendered = render(<FailuresPage />, { nixie: stub.nixie });

  const places = await rendered.findByRole('list', { name: 'Refused places' });

  const lines = within(places)
    .getAllByRole('listitem')
    .map((row) => row.textContent);

  const failing = within(rendered.getByRole('list', { name: 'What keeps failing' }));

  expect({ lines, failing: failing.queryAllByRole('listitem') }).toStrictEqual({
    lines: [
      expect.stringMatching(
        /^courier\.poll has been kept from https:\/\/north\.example since .*1970.*: no rule covers it\.$/u,
      ),
      expect.stringMatching(
        /^ferry\.listen has been kept from https:\/\/south\.example since .*1970.*: the rules gave no answer\.$/u,
      ),
    ],
    failing: [],
  });
});

test('it drops the line of a refused place once the rules allow it, with no reload', async () => {
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'kernel.status': {
      holds: [],
      failing: [],
      leftOut: [],
      refusedPlaces: [
        {
          work: 'courier.poll',
          origin: 'https://north.example',
          reason: 'no rule covers it',
          sinceMs: 0,
        },
      ],
    },
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <FailuresPage />
    </LiveProvider>,
    { nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } } },
  );

  const line = await rendered.findByText(/courier\.poll has been kept from/u);

  stub.updateValue('kernel.status', { holds: [], failing: [], leftOut: [], refusedPlaces: [] });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.reach-ruled' }),
  });

  await waitForElementToBeRemoved(line);

  expect(rendered.queryByText('Refused places')).toBeNull();
});
