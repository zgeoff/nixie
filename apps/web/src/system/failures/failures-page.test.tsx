import { expect, test } from 'bun:test';
import { act, waitFor, waitForElementToBeRemoved, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { render } from '../test-utils/render.tsx';
import { FailuresPage } from './failures-page.tsx';

test('it says what each kind of failure means for you', async () => {
  const stub = buildStubNixie({
    'kernel.status': {
      holds: [],
      failing: [
        { worker: 'kernel.due', times: 2, sinceMs: 1_800_000_000_000, reason: 'the disk is full' },
        {
          worker: 'kernel.sends',
          times: 3,
          sinceMs: 1_800_000_000_000,
          reason: 'the rules were busy',
          send: { actionID: 'action-1', operation: 'courier.mail' },
        },
        {
          worker: 'garden-beds',
          times: 1,
          sinceMs: 1_800_000_000_000,
          reason: 'the index is full',
          untilRestart: true,
        },
        {
          worker: 'garden-map',
          times: 1,
          sinceMs: 1_800_000_000_000,
          reason: 'missing tile',
          needsRebuild: true,
        },
        {
          worker: 'garden-export',
          times: 1,
          sinceMs: 1_800_000_000_000,
          reason: 'missing file',
          notRetried: true,
        },
      ],
      leftOut: [],
      refusedPlaces: [],
    },
  });

  const rendered = renderWithRouter(<FailuresPage />, { nixie: stub.nixie });

  const rows = await rendered.findAllByRole('listitem');

  const link = rendered.getByRole('link', { name: 'View action' });

  expect(link).toHaveAttribute('href', '/activity?action=action-1');
  expect(rendered.queryByText('nixie keeps trying.')).toBeNull();

  expect(rows.map((row) => row.textContent)).toStrictEqual([
    expect.stringMatching(/kernel\.due.*Retrying.*the disk is full.*2027.*2 failures/u),
    expect.stringMatching(
      /courier\.mail.*Waiting to send.*the rules were busy.*will check your rules again\..*2027/u,
    ),
    expect.stringMatching(
      /garden-beds.*Stopped.*the index is full.*misses anything newer until nixie restarts.*2027/u,
    ),
    expect.stringMatching(/garden-map.*Incomplete.*missing tile.*rebuilds the list.*2027/u),
    expect.stringMatching(/garden-export.*Failed.*missing file.*does not try it again.*2027/u),
  ]);
});

test('it shows the latest reason of a worker within a minute, though no event tells of it', async () => {
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.status': {
      holds: [],
      failing: [
        { worker: 'kernel.due', times: 2, sinceMs: 1_800_000_000_000, reason: 'the disk is full' },
      ],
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
    failing: [
      { worker: 'kernel.due', times: 3, sinceMs: 1_800_000_000_000, reason: 'the key is lost' },
    ],
    leftOut: [],
    refusedPlaces: [],
  });

  act(() => {
    timer.advance(60_000);
  });

  const row = await rendered.findByText(/the key is lost/u);

  expect(row).not.toHaveTextContent('the disk is full');
});

test('it lists each refused place, apart from what fails, with the work it stopped', async () => {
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
          sinceMs: 1_800_000_000_000,
        },
        {
          work: 'ferry.listen',
          origin: 'https://south.example',
          reason: 'the rules gave no answer',
          sinceMs: 1_800_003_600_000,
        },
      ],
    },
  });

  const rendered = render(<FailuresPage />, { nixie: stub.nixie });

  const places = await rendered.findByRole('list', { name: 'Refused places' });

  expect(rendered.queryByText('Nothing keeps failing.')).toBeNull();

  const rows = within(places).getAllByRole('listitem');

  const lines = rows.map((row) => ({
    place: within(row).getByRole('heading').textContent,
    facts: within(row)
      .getAllByRole('paragraph')
      .map((part) => part.textContent),
  }));

  const times = rows.map((row) => row.querySelector('time')?.dateTime);
  const failing = within(rendered.getByRole('list', { name: 'What keeps failing' }));

  expect({ lines, times, failing: failing.queryAllByRole('listitem') }).toStrictEqual({
    lines: [
      {
        place: 'https://north.example',
        facts: ['no rule covers it', expect.stringMatching(/^courier\.poll · Since .*2027/u)],
      },
      {
        place: 'https://south.example',
        facts: [
          'the rules gave no answer',
          expect.stringMatching(/^ferry\.listen · Since .*2027/u),
        ],
      },
    ],
    times: ['2027-01-15T08:00:00.000Z', '2027-01-15T09:00:00.000Z'],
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
          sinceMs: 1_800_000_000_000,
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

  const line = await rendered.findByText('https://north.example');

  stub.updateValue('kernel.status', { holds: [], failing: [], leftOut: [], refusedPlaces: [] });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.reach-ruled' }),
  });

  await waitForElementToBeRemoved(line);

  expect(rendered.queryByText('Refused places')).toBeNull();
});

test('it drops the line of a place that its work no longer names within a minute, though no event tells of it', async () => {
  const timer = buildStubTimer();

  const north = {
    work: 'courier.poll',
    origin: 'https://north.example',
    reason: 'no rule covers it',
    sinceMs: 1_800_000_000_000,
  };

  const south = { ...north, origin: 'https://south.example' };

  const stub = buildStubNixie({
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [north, south] },
  });

  const rendered = render(<FailuresPage />, {
    nixie: { ...stub.nixie, startTimer: timer.startTimer },
  });

  await rendered.findByText('https://north.example');

  stub.updateValue('kernel.status', {
    holds: [],
    failing: [],
    leftOut: [],
    refusedPlaces: [south],
  });

  act(() => {
    timer.advance(60_000);
  });

  await waitFor(() => {
    expect(rendered.queryByText('https://north.example')).toBeNull();
  });

  const places = within(rendered.getByRole('list', { name: 'Refused places' }));

  expect(places.getAllByRole('listitem').map((row) => row.textContent)).toStrictEqual([
    expect.stringContaining('https://south.example'),
  ]);
});

test('it refreshes the list after a failed read without showing a false all clear', async () => {
  const user = userEvent.setup();
  const empty = { holds: [], failing: [], leftOut: [], refusedPlaces: [] };
  const stub = buildStubNixie({ 'kernel.status': empty });

  stub.updateResult('kernel.status', { kind: 'stopped', hasBegun: false });

  const page = render(<FailuresPage />, { nixie: stub.nixie });

  const alert = await page.findByRole('alert');

  expect(page.queryByText('Nothing keeps failing.')).toBeNull();

  stub.updateValue('kernel.status', empty);

  await user.click(within(alert).getByRole('button', { name: 'Load it again' }));
  await page.findByText('Nothing keeps failing.');

  expect(alert).not.toBeInTheDocument();
});
