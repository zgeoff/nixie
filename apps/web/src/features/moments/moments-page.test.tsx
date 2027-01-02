import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubLock } from '../../system/test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { buildMomentsModule } from './build-moments-module.tsx';
import { MomentsPage } from './moments-page.tsx';
import { buildMockMomentRead } from './test-utils/build-mock-moment-read.ts';
import { buildMockMomentSummary } from './test-utils/build-mock-moment-summary.ts';
import type { MomentsSearch } from './types.ts';

function setupTest() {
  const stub = buildStubNixie({
    'moments.find': { moments: [], next: null, isMeaningReady: true },
  });

  const timer = buildStubTimer();
  const lock = buildStubLock();
  const onSearch = mock<(search: MomentsSearch) => void>();

  return {
    stub,
    timer,
    lock,
    onSearch,
    user: userEvent.setup(),
    open: (search: MomentsSearch = {}) =>
      renderWithRouter(<MomentsPage onSearch={onSearch} search={search} />, {
        nixie: { ...stub.nixie, startTimer: timer.startTimer },
        lock: lock.lock,
        modules: [
          {
            name: 'threads',
            describeThread: (source) => {
              const origin =
                source.threadID === 'garden-plan'
                  ? { label: 'Garden plan', to: '/threads/garden-plan' }
                  : null;

              return Promise.resolve(origin);
            },
          },
        ],
      }),
  };
}

test('it clears a moments search without losing the retired filter', async () => {
  const ctx = setupTest();
  const rendered = ctx.open({ query: 'iris', retired: true });

  const clear = await rendered.findByRole('button', { name: 'Clear the search' });

  await ctx.user.click(clear);

  expect(ctx.onSearch).toHaveBeenCalledExactlyOnceWith({ retired: true });
});

test('it lists the moments newest first, each linked to its page', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find', {
    moments: [
      buildMockMomentSummary({ momentID: 'moment-1', title: 'The ladder on the stairs' }),
      buildMockMomentSummary({
        momentID: 'moment-2',
        title: 'The night the boiler gave out',
        keptAtMs: Date.UTC(2026, 9, 5, 21),
      }),
    ],
    next: null,
    isMeaningReady: true,
  });

  const rendered = ctx.open();

  const list = await rendered.findByRole('list', { name: 'Moments' });

  await within(list).findAllByRole('listitem');

  expect(
    within(list)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]),
  ).toStrictEqual([
    ['The night the boiler gave out', '/moments/moment-2'],
    ['The ladder on the stairs', '/moments/moment-1'],
  ]);
});

test('it says how to get a moment when there is none yet', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const line = await rendered.findByText(/^No moments yet/u);

  expect(line).toHaveTextContent('No moments yet. Ask nixie to keep a part of your conversation.');
});

test('it says who kept a moment, when it changed, its reflections and that it is retired', async () => {
  const ctx = setupTest();
  const editedAtMs = Date.UTC(2026, 9, 4, 9);

  ctx.stub.updateValue('moments.find', {
    moments: [
      buildMockMomentSummary({
        threadID: 'garden-plan',
        editedAtMs,
        reflectionCount: 2,
        state: 'retired',
      }),
    ],
    next: null,
    isMeaningReady: true,
  });

  const rendered = ctx.open({ retired: true });

  const row = await rendered.findByRole('listitem', { name: 'How the garden gets watered' });

  const times = [...row.querySelectorAll('time')].map((time) => time.dateTime);

  const origin = await within(row).findByRole('link', { name: 'Garden plan' });

  expect(origin).toHaveAttribute('href', '/threads/garden-plan');
  expect(row).toHaveTextContent(/Kept in Garden plan.* · edited .* · 2 reflections$/u);
  expect(within(row).getByText('Retired')).toBeVisible();
  expect(times).toStrictEqual(['2026-10-01T09:00:00.000Z', new Date(editedAtMs).toISOString()]);
});

test('it shows older moments when you ask for them', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find', {
    moments: [buildMockMomentSummary({ title: 'The ladder on the stairs' })],
    next: '40',
    isMeaningReady: true,
  });

  const rendered = ctx.open();

  const older = await rendered.findByRole('button', { name: 'Show older moments' });

  ctx.stub.updateValue('moments.find', {
    moments: [buildMockMomentSummary({ momentID: 'moment-2', title: 'The first frost' })],
    next: null,
    isMeaningReady: true,
  });

  await ctx.user.click(older);
  await rendered.findByRole('listitem', { name: 'The first frost' });

  expect(rendered.getAllByRole('listitem')).toHaveLength(2);
  expect(rendered.queryByRole('button', { name: 'Show older moments' })).toBeNull();
  expect(ctx.stub.calls.at(-1)?.input).toStrictEqual({ limit: 50, after: '40' });
});

test('it asks for the older moments again when they did not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find', {
    moments: [buildMockMomentSummary({ title: 'The ladder on the stairs' })],
    next: '40',
    isMeaningReady: true,
  });

  const rendered = ctx.open();

  const older = await rendered.findByRole('button', { name: 'Show older moments' });

  ctx.stub.updateResult('moments.find', { kind: 'unreachable', operation: 'moments.find' });

  await ctx.user.click(older);

  const alert = await rendered.findByRole('alert');

  await ctx.user.click(older);

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.input)).toStrictEqual([
      { limit: 50 },
      { limit: 50, after: '40' },
      { limit: 50, after: '40' },
    ]);
  });

  expect(alert).toHaveTextContent('Older moments did not load.');
  expect(rendered.getByRole('link', { name: 'The ladder on the stairs' })).toBeVisible();
  expect(rendered.queryByRole('button', { name: 'Try again' })).toBeNull();
});

test('it keeps the moments in view while a filter changes', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find', {
    moments: [buildMockMomentSummary({ title: 'Herb bed' })],
    next: null,
    isMeaningReady: true,
  });

  const rendered = renderLivePages({
    module: buildMomentsModule({ memory: null }),
    path: '/moments',
    stub: ctx.stub,
  });

  const row = await rendered.findByRole('listitem', { name: 'Herb bed' });

  const gate = ctx.stub.hold('moments.find');

  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Show retired moments' }));

  await waitFor(() => {
    expect(ctx.stub.calls.filter((call) => call.operation === 'moments.find')).toHaveLength(2);
  });

  expect(row).toBeVisible();

  gate.resolve();
});

test('it keeps the last moments when a new search fails', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find', {
    moments: [buildMockMomentSummary({ title: 'The ladder on the stairs' })],
    next: null,
    isMeaningReady: true,
  });

  const rendered = renderLivePages({
    module: buildMomentsModule({ memory: null }),
    path: '/moments?query=ladder',
    stub: ctx.stub,
  });

  const row = await rendered.findByRole('listitem', { name: 'The ladder on the stairs' });

  ctx.stub.updateResult('moments.find', { kind: 'unreachable', operation: 'moments.find' });

  await ctx.user.type(rendered.getByRole('searchbox', { name: 'Words' }), 's{Enter}');

  await expect(rendered.findByRole('alert')).resolves.toHaveTextContent(
    'The moments did not load. These are still the earlier results.',
  );

  expect(row).toBeVisible();
});

test('it searches for the words you type', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  await ctx.user.type(words, ' landing ');
  await ctx.user.click(rendered.getByRole('button', { name: 'Search' }));

  expect(ctx.onSearch).toHaveBeenCalledExactlyOnceWith({ query: 'landing' });
});

test('it shows search results in the order the search ranks them', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find', {
    moments: [
      buildMockMomentSummary({ title: 'The ladder on the landing' }),
      buildMockMomentSummary({
        momentID: 'moment-2',
        title: 'The boiler repair',
        keptAtMs: Date.UTC(2026, 9, 5, 21),
      }),
    ],
    next: null,
    isMeaningReady: true,
  });

  const rendered = ctx.open({ query: 'landing' });

  const rows = await rendered.findAllByRole('listitem');

  expect(rows.map((row) => within(row).getByRole('link').textContent)).toStrictEqual([
    'The ladder on the landing',
    'The boiler repair',
  ]);
});

test('it shows retired moments only once you ask, and keeps your words', async () => {
  const ctx = setupTest();
  const rendered = ctx.open({ query: 'landing' });

  const box = await rendered.findByRole('checkbox', { name: 'Show retired moments' });

  await ctx.user.click(box);

  expect(ctx.stub.calls[0]?.input).toStrictEqual({ query: 'landing', limit: 50 });
  expect(ctx.onSearch).toHaveBeenCalledExactlyOnceWith({ query: 'landing', retired: true });
});

test('it says when no moment matches, and when the search went by words alone', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find', { moments: [], next: null, isMeaningReady: false });

  const rendered = ctx.open({ query: 'kettle' });

  await rendered.findByText('No moment matches the search.');

  expect(rendered.getByText(/^This search went by words alone/u)).toBeInTheDocument();
});

test('it loads the moments again after a read that failed', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('moments.find', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'no room',
  });

  const rendered = ctx.open();

  const again = await rendered.findByRole('button', { name: 'Try again' });

  ctx.stub.updateValue('moments.find', { moments: [], next: null, isMeaningReady: true });

  await ctx.user.click(again);

  await expect(rendered.findByText(/^No moments yet/u)).resolves.toBeInTheDocument();
});

test('it saves every moment as one file', async () => {
  const ctx = setupTest();
  const files: Blob[] = [];

  const createURL = spyOn(URL, 'createObjectURL').mockImplementation((file) => {
    if (file instanceof Blob) {
      files.push(file);
    }

    return 'blob:moments';
  });

  onTestFinished(() => {
    createURL.mockRestore();
  });

  ctx.stub.updateValue('moments.find', {
    moments: [buildMockMomentSummary()],
    next: null,
    isMeaningReady: true,
  });

  ctx.stub.updateValue('moments.read', buildMockMomentRead({ entries: [] }));

  const rendered = ctx.open();

  const save = await rendered.findByRole('button', { name: 'Export' });

  await ctx.user.click(save);
  await rendered.findByText('Saved 1 moment as nixie-moments.json.');

  const text = await files[0]?.text();

  const saved: unknown = JSON.parse(text ?? 'null');

  expect(saved).toMatchObject({
    moments: [{ momentID: 'moment-1', title: 'How the garden gets watered' }],
  });
});

test('it saves nothing when the browser locks before the export ends', async () => {
  const ctx = setupTest();
  const createURL = spyOn(URL, 'createObjectURL');

  onTestFinished(() => {
    createURL.mockRestore();
  });

  ctx.stub.updateValue('moments.find', {
    moments: [buildMockMomentSummary()],
    next: null,
    isMeaningReady: true,
  });

  ctx.stub.updateValue('moments.read', buildMockMomentRead());

  const rendered = ctx.open();

  const save = await rendered.findByRole('button', { name: 'Export' });

  const gate = ctx.stub.hold('moments.read');

  await ctx.user.click(save);

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain('moments.read');
  });

  ctx.lock.update({ kind: 'covered' });
  gate.resolve();

  await rendered.findByText(/^The export did not finish, so nothing was saved\./u);

  expect(createURL).not.toHaveBeenCalled();
});

test('it searches while you type without dropping the agent or retired filter', async () => {
  const ctx = setupTest();
  const rendered = ctx.open({ whose: 'system', retired: true });

  const words = await rendered.findByRole('searchbox', { name: 'Words' });

  await ctx.user.type(words, 'marsh');

  act(() => {
    ctx.timer.advance(300);
  });

  expect(ctx.onSearch).toHaveBeenCalledExactlyOnceWith({
    query: 'marsh',
    whose: 'system',
    retired: true,
  });
});

test('it keeps the filters on a moment link', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find', {
    moments: [buildMockMomentSummary({ title: 'First light' })],
    next: null,
    isMeaningReady: true,
  });

  const rendered = ctx.open({ query: 'light', whose: 'system', retired: true });

  const link = await rendered.findByRole('link', { name: 'First light' });

  const search = new URL(link.getAttribute('href') ?? '', 'https://app.example').searchParams;

  expect(Object.fromEntries(search)).toStrictEqual({
    query: 'light',
    whose: 'system',
    retired: 'true',
  });
});

test('it clears every filter when there is no match for the selected agent', async () => {
  const ctx = setupTest();
  const rendered = ctx.open({ whose: 'system', retired: true });

  const clear = await rendered.findByRole('button', { name: 'Clear filters' });

  await ctx.user.click(clear);

  expect(ctx.onSearch).toHaveBeenCalledExactlyOnceWith({});
});

test('it keeps a moment in view during search and removes it when the result is empty', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.find', {
    moments: [buildMockMomentSummary({ title: 'Herb bed' })],
    next: null,
    isMeaningReady: true,
  });

  const rendered = renderLivePages({
    module: buildMomentsModule({ memory: null }),
    path: '/moments',
    stub: ctx.stub,
  });

  const row = await rendered.findByRole('listitem', { name: 'Herb bed' });

  const search = rendered.getByRole('searchbox', { name: 'Words' });
  const gate = ctx.stub.hold('moments.find');

  ctx.stub.updateValue('moments.find', { moments: [], next: null, isMeaningReady: true });

  await ctx.user.type(search, 'rose{Enter}');

  await waitFor(() => {
    expect(ctx.stub.calls.filter((call) => call.operation === 'moments.find')).toHaveLength(2);
  });

  expect(row).toBeVisible();
  expect(search).toHaveFocus();
  expect(rendered.queryByText('No moment matches the search.')).toBeNull();

  gate.resolve();

  await rendered.findByText('No moment matches the search.');

  expect(row).not.toBeInTheDocument();
});
