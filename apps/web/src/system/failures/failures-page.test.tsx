import { expect, test } from 'bun:test';
import { act, waitFor, waitForElementToBeRemoved, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { render } from '../test-utils/render.tsx';
import { FailuresPage } from './failures-page.tsx';
import { ReopenedFailuresPage } from './test-utils/reopened-failures-page.tsx';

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
      ],
      leftOut: [],
      refusedPlaces: [],
    },
  });

  const rendered = render(<FailuresPage />, { nixie: stub.nixie });

  const rows = await rendered.findAllByRole('listitem');

  expect(rows.map((row) => row.textContent)).toStrictEqual([
    expect.stringMatching(
      /^kernel\.due keeps failing since .*2027.*: the disk is full\. nixie keeps trying\.$/u,
    ),
    expect.stringMatching(
      /^courier\.mail is waiting to go out since .*2027.*, because nixie could not check your rules: the rules were busy\. nixie keeps trying\.$/u,
    ),
    expect.stringMatching(
      /^garden-beds stopped at .*2027.*: the index is full\. It misses anything newer until nixie restarts\.$/u,
    ),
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

test('it takes the list away when nixie does not answer, and shows the next one it gives', async () => {
  const user = userEvent.setup();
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

  stub.loseAnswer('kernel.status');

  act(() => {
    timer.advance(60_000);
  });

  const alert = await rendered.findByRole('alert');

  const silent = { alert: alert.textContent, list: rendered.queryByText(/the disk is full/u) };

  await user.click(rendered.getByRole('button', { name: 'Load it again' }));

  const row = await rendered.findByText(/the disk is full/u);

  expect({ silent, row: row.textContent, alert: rendered.queryByRole('alert') }).toStrictEqual({
    silent: { alert: expect.stringContaining('nixie doesn’t answer'), list: null },
    row: expect.stringContaining('kernel.due keeps failing'),
    alert: null,
  });
});

test('it shows no list that was read before the page opened, and says when nixie stays silent', async () => {
  const user = userEvent.setup();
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

  const rendered = render(<ReopenedFailuresPage />, {
    nixie: { ...stub.nixie, startTimer: timer.startTimer },
  });

  await rendered.findByText(/the disk is full/u);

  stub.hold('kernel.status');

  await user.click(rendered.getByRole('button', { name: 'Open it again' }));

  const opened = {
    loading: rendered.queryByText('Loading what keeps failing…') !== null,
    list: rendered.queryByText(/the disk is full/u),
  };

  act(() => {
    timer.advance(60_000);
  });

  const alert = await rendered.findByRole('alert');

  expect({ opened, alert: alert.textContent }).toStrictEqual({
    opened: { loading: true, list: null },
    alert: expect.stringContaining('nixie doesn’t answer'),
  });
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

  const rows = within(places).getAllByRole('listitem');
  const lines = rows.map((row) => row.textContent);
  const times = rows.map((row) => row.querySelector('time')?.dateTime);
  const failing = within(rendered.getByRole('list', { name: 'What keeps failing' }));

  expect({ lines, times, failing: failing.queryAllByRole('listitem') }).toStrictEqual({
    lines: [
      expect.stringMatching(
        /^courier\.poll has been kept from https:\/\/north\.example since .*2027.*: no rule covers it\.$/u,
      ),
      expect.stringMatching(
        /^ferry\.listen has been kept from https:\/\/south\.example since .*2027.*: the rules gave no answer\.$/u,
      ),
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

  const line = await rendered.findByText(/courier\.poll has been kept from/u);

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

  await rendered.findByText(/kept from https:\/\/north\.example/u);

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
    expect(rendered.queryByText(/kept from https:\/\/north\.example/u)).toBeNull();
  });

  const places = within(rendered.getByRole('list', { name: 'Refused places' }));

  expect(places.getAllByRole('listitem').map((row) => row.textContent)).toStrictEqual([
    expect.stringContaining('https://south.example'),
  ]);
});
