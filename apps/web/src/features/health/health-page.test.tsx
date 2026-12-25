import { expect, onTestFinished, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { focusManager } from '@tanstack/react-query';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import type { WebModule } from '../../system/modules/types.ts';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { healthModule } from './health-module.ts';
import { HealthPage } from './health-page.tsx';
import type { HealthRead } from './types.ts';

function setupTest(
  report: HealthRead,
  others: {
    readonly backups?: OutputOf<'backups.read'>;
    readonly models?: OutputOf<'models.read'>;
  } = {},
  modules: readonly WebModule[] = [],
) {
  const timer = buildStubTimer();
  const page = { isShown: true };

  const stub = buildStubNixie({
    'health.read': report,
    ...(others.backups === undefined ? {} : { 'backups.read': others.backups }),
    ...(others.models === undefined ? {} : { 'models.read': others.models }),
  });

  const rendered = renderWithRouter(<HealthPage />, {
    modules,
    nixie: {
      ...stub.nixie,
      startTimer: timer.startTimer,
      page: { ...stub.nixie.page, isShown: () => page.isShown },
    },
  });

  return {
    stub,
    page,
    timer,
    rendered,
    user: userEvent.setup(),
    passMinute: () => {
      act(() => {
        timer.advance(60_000);
      });
    },
    passTime: (durationMs: number) => {
      act(() => {
        timer.advance(durationMs);
      });
    },
    readRows: (name: string) =>
      within(rendered.getByRole('list', { name }))
        .getAllByRole('listitem')
        .map((row) => row.textContent),
  };
}

test('it lists each part that is not well first, with its reason, then the others with their note', async () => {
  const ctx = setupTest({
    status: 'degraded',
    parts: [
      { part: 'store', isReady: true },
      { part: 'disk', isReady: false, reason: 'the volume that holds nixie.db is 93% full' },
      { part: 'backups', isReady: false, reason: 'no backup was received for two intervals' },
      { part: 'greenhouse', isReady: true, note: 'the vents are shut' },
    ],
  });

  const status = await ctx.rendered.findByRole('status');

  const headings = ctx.rendered.getAllByRole('heading', { level: 2 });

  expect({
    status: status.textContent,
    headings: headings.map((heading) => heading.textContent),
    failing: ctx.readRows('Needs a look'),
    well: ctx.readRows('Well'),
  }).toStrictEqual({
    status: 'nixie works, but something it needs isn’t well.',
    headings: ['Needs a look', 'Well'],
    failing: [
      'DiskThe volume that holds nixie.db is 93% full.',
      'BackupsNo backup was received for two intervals.',
    ],
    well: ['Database', 'greenhouseThe vents are shut.'],
  });
});

test('it opens what keeps failing from the part for background work', async () => {
  const ctx = setupTest({
    status: 'ready',
    parts: [{ part: 'work', isReady: false, reason: 'this work keeps failing: sandboxes.host' }],
  });

  const link = await ctx.rendered.findByRole('link', { name: 'What keeps failing' });

  await ctx.user.click(link);

  expect(ctx.rendered.router.state.location.pathname).toBe('/failures');
});

test('it reads the parts again within a minute, though no event tells of a change', async () => {
  const ctx = setupTest({ status: 'ready', parts: [{ part: 'disk', isReady: true }] });

  await ctx.rendered.findByText('All is well.');

  ctx.stub.updateValue('health.read', {
    status: 'degraded',
    parts: [{ part: 'disk', isReady: false, reason: 'the volume that holds nixie.db is 93% full' }],
  });

  ctx.passMinute();

  const reason = await ctx.rendered.findByText('The volume that holds nixie.db is 93% full.');

  expect(reason).toBeInTheDocument();
});

test('it takes the last report away when nixie does not answer, and shows the next one it gives', async () => {
  const ctx = setupTest({ status: 'ready', parts: [{ part: 'disk', isReady: true }] });

  await ctx.rendered.findByText('All is well.');

  ctx.stub.loseAnswer('health.read');
  ctx.passMinute();

  const alert = await ctx.rendered.findByRole('alert');

  const whileSilent = { alert: alert.textContent, status: ctx.rendered.queryByRole('status') };

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Read it again' }));

  const back = await ctx.rendered.findByText('All is well.');

  expect({
    whileSilent,
    back: back.textContent,
    alert: ctx.rendered.queryByRole('alert'),
  }).toStrictEqual({
    whileSilent: {
      alert: expect.stringContaining('nixie doesn’t answer'),
      status: null,
    },
    back: 'All is well.',
    alert: null,
  });
});

test('it takes the last report away when a read stays open for a minute', async () => {
  const ctx = setupTest({ status: 'ready', parts: [{ part: 'disk', isReady: true }] });

  await ctx.rendered.findByText('All is well.');

  ctx.stub.hold('health.read');
  ctx.passMinute();

  // one timer for the next minute, and one for the read that is open
  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(2);
  });

  ctx.passMinute();

  await ctx.rendered.findByRole('alert');

  expect(ctx.rendered.queryByText('All is well.')).toBeNull();
});

test('it shows no report from before the page was hidden for a minute', async () => {
  const ctx = setupTest({ status: 'ready', parts: [{ part: 'disk', isReady: true }] });

  await ctx.rendered.findByText('All is well.');

  ctx.page.isShown = false;

  ctx.passMinute();

  await ctx.rendered.findByText('Reading how nixie is…');

  expect(ctx.rendered.queryByText('All is well.')).toBeNull();
});

test('it says when storage last took a backup, and links to each page that the app has', async () => {
  const ctx = setupTest(
    { status: 'ready', parts: [] },
    {
      backups: {
        state: 'on',
        lastReceivedAtMs: 1_796_117_400_000,
        waiting: null,
        failure: null,
        lastCheck: null,
        forget: 'complete',
        restoredCopyTakenAtMs: null,
        waitsForResume: false,
        notice: null,
      },
      models: {
        providers: [
          {
            id: 'orchard',
            name: 'Orchard plan',
            state: 'ended',
            connect: 'code',
            account: 'plus',
            signIn: null,
            isPlainHTTP: false,
            fingerprint: null,
            lastDay: null,
            asks: null,
            pricesFrom: null,
            warning: null,
            cap: null,
            models: [],
          },
        ],
        conversation: { choice: null, waiting: null },
        task: { choice: null, waiting: null },
        small: null,
        contextWindows: { conversation: null, task: null },
        taskModels: {},
        copies: null,
        issues: [],
      },
    },
    [{ name: 'models', nav: [{ label: 'Models', to: '/models' }] }],
  );

  const label = await ctx.rendered.findByText(/^Last good backup:/u);

  await ctx.rendered.findByText('Orchard plan (plus): needs a new sign-in');

  expect({
    time: label.querySelector('time')?.dateTime,
    links: ctx.rendered.getAllByRole('link').map((link) => link.textContent),
  }).toStrictEqual({ time: '2026-12-01T09:30:00.000Z', links: ['See the models'] });
});

test.each<[OutputOf<'backups.read'>, string]>([
  [{ state: 'off' }, 'Off: this nixie keeps no backups.'],
  [
    {
      state: 'on',
      lastReceivedAtMs: null,
      waiting: null,
      failure: null,
      lastCheck: null,
      forget: 'complete',
      restoredCopyTakenAtMs: null,
      waitsForResume: false,
      notice: null,
    },
    'Storage has received no backup yet.',
  ],
  [
    {
      state: 'on',
      lastReceivedAtMs: 1_796_117_400_000,
      waiting: null,
      failure: null,
      lastCheck: null,
      forget: 'unknown',
      restoredCopyTakenAtMs: 1_796_113_800_000,
      waitsForResume: true,
      notice: null,
    },
    'Nothing is backed up until you resume nixie after the restore.',
  ],
])('it words the backups %j', async (backups, text) => {
  const ctx = setupTest({ status: 'ready', parts: [] }, { backups });

  const line = await ctx.rendered.findByText(text);

  expect(line).toBeInTheDocument();
});

test('it says which backup nixie was restored from once you resume it, with no wait for the next minute', async () => {
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'health.read': { status: 'ready', parts: [] },
    'backups.read': {
      state: 'on',
      lastReceivedAtMs: null,
      waiting: null,
      failure: null,
      lastCheck: null,
      forget: 'complete',
      restoredCopyTakenAtMs: 1_796_113_800_000,
      waitsForResume: true,
      notice: null,
    },
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <HealthPage />
    </LiveProvider>,
    {
      modules: [healthModule],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    },
  );

  await rendered.findByText('Nothing is backed up until you resume nixie after the restore.');

  stub.updateValue('backups.read', {
    state: 'on',
    lastReceivedAtMs: null,
    waiting: null,
    failure: null,
    lastCheck: null,
    forget: 'complete',
    restoredCopyTakenAtMs: 1_796_113_800_000,
    waitsForResume: false,
    notice: null,
  });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.released' }),
  });

  const line = await rendered.findByText(
    /^Storage has received no backup since nixie was restored\./u,
  );

  expect({
    text: line.textContent,
    copyTakenAt: line.querySelector('time')?.dateTime,
  }).toStrictEqual({
    text: expect.stringContaining('nixie was restored from a backup taken on '),
    copyTakenAt: '2026-12-01T08:30:00.000Z',
  });
});

test('it leaves out the backups and the providers in an app without those features', async () => {
  const ctx = setupTest({ status: 'ready', parts: [{ part: 'store', isReady: true }] });

  await ctx.rendered.findByText('All is well.');

  ctx.stub.updateValue('health.read', {
    status: 'ready',
    parts: [{ part: 'store', isReady: true, note: 'a copy is under way' }],
  });

  ctx.passMinute();

  // this read went out after both others, so nixie has answered those too
  await ctx.rendered.findByText('A copy is under way.');

  expect({
    asked: ctx.stub.calls.map((call) => call.operation),
    headings: ctx.rendered.getAllByRole('heading').map((heading) => heading.textContent),
  }).toStrictEqual({
    asked: ['health.read', 'backups.read', 'models.read', 'health.read'],
    headings: ['Health', 'Well'],
  });
});

test('it keeps the report while a read that began a moment ago is open as the minute ends', async () => {
  const ctx = setupTest({ status: 'ready', parts: [{ part: 'disk', isReady: true }] });

  await ctx.rendered.findByText('All is well.');

  ctx.stub.updateValue('health.read', {
    status: 'ready',
    parts: [{ part: 'disk', isReady: true, note: 'the disk was swept' }],
  });

  ctx.passMinute();

  await ctx.rendered.findByText('The disk was swept.');

  ctx.stub.hold('health.read');
  ctx.passTime(30_000);

  // you come back to the window, which reads at once
  onTestFinished(() => {
    focusManager.setFocused(undefined);
  });

  act(() => {
    focusManager.setFocused(true);
  });

  await waitFor(() => {
    expect(ctx.stub.calls.filter((call) => call.operation === 'health.read')).toHaveLength(3);
  });

  ctx.passTime(30_000);

  expect(ctx.rendered.queryByText('The disk was swept.')).toBeInTheDocument();
});
