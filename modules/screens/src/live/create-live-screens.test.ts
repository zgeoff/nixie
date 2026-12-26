import { expect, test } from 'bun:test';
import { createLiveScreens } from './create-live-screens.ts';

function setupTest() {
  const live = createLiveScreens();

  const openTab = (screenID = 'scn-hall') => {
    const tab = { screenID, send: () => {} };

    live.addTab(tab);

    return tab;
  };

  const size = {
    width: 800,
    height: 600,
    pixelRatio: 1,
    theme: 'light',
    zone: 'Australia/Sydney',
    isDrawn: true,
  } as const;

  const view = { viewID: 'view-1', shownID: 'shown-1', inputKey: 'key-1', handlers: [] };

  return { live, openTab, size, view };
}

test('it counts two tabs of one browser as one screen, online until 60 seconds after the last closes', () => {
  const ctx = setupTest();
  const first = ctx.openTab();
  const second = ctx.openTab();

  ctx.live.removeTab(first, 1000);

  const withOne = ctx.live.isOnline('scn-hall', 500_000);

  ctx.live.removeTab(second, 500_000);

  expect({
    withOne,
    justAfter: ctx.live.isOnline('scn-hall', 559_999),
    later: ctx.live.isOnline('scn-hall', 560_000),
  }).toStrictEqual({ withOne: true, justAfter: true, later: false });
});

test('it takes a screen that never connected for offline', () => {
  const ctx = setupTest();

  expect(ctx.live.isOnline('scn-hall', 0)).toBe(false);
});

test('it takes the size of the tab that draws the screen before a newer one of another tab', () => {
  const ctx = setupTest();
  const drawing = ctx.openTab();
  const other = ctx.openTab();

  ctx.live.setSize(drawing, ctx.size, 1000);
  ctx.live.setSize(other, { ...ctx.size, width: 300, isDrawn: false }, 2000);

  expect(ctx.live.pickSize('scn-hall')).toStrictEqual(ctx.size);
});

test('it falls back to a tab that draws nothing once the one that drew has closed', () => {
  const ctx = setupTest();
  const drawing = ctx.openTab();
  const other = ctx.openTab();

  ctx.live.setSize(drawing, ctx.size, 1000);
  ctx.live.setSize(other, { ...ctx.size, width: 300, isDrawn: false }, 500);
  ctx.live.removeTab(drawing, 2000);

  expect(ctx.live.pickSize('scn-hall')?.width).toBe(300);
});

test('it lists the pages open in every tab, and drops one unheard from for 120 seconds', () => {
  const ctx = setupTest();
  const first = ctx.openTab();
  const second = ctx.openTab();

  ctx.live.setViews(first, [ctx.view], [], 0);
  ctx.live.setViews(second, [{ ...ctx.view, viewID: 'view-2' }], [], 60_000);

  expect({
    now: ctx.live.listViews('shown-1', 60_000).map((view) => view.viewID),
    later: ctx.live.listViews('shown-1', 120_000).map((view) => view.viewID),
  }).toStrictEqual({ now: ['view-1', 'view-2'], later: ['view-2'] });
});

test('it keeps up to 16 open pages of one shown thing', () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.live.setViews(
    tab,
    Array.from({ length: 20 }, (_unused, index) => ({
      ...ctx.view,
      viewID: `view-${String(index)}`,
    })),
    [],
    0,
  );

  expect(ctx.live.listViews('shown-1', 0)).toHaveLength(16);
});

test('it keeps the last 20 errors of a page', () => {
  const ctx = setupTest();
  const page = { shownID: 'shown-1', revision: 1 };

  for (let count = 1; count <= 21; count += 1) {
    ctx.live.addError(page, { atMs: count, message: `broken ${String(count)}` });
  }

  const errors = ctx.live.listErrors(page);

  expect([errors.length, errors[0]?.message, errors.at(-1)?.message]).toStrictEqual([
    20,
    'broken 2',
    'broken 21',
  ]);
});

test('it tells a subscriber of a tab that opens, until it unsubscribes', () => {
  const ctx = setupTest();
  const heard: string[] = [];

  const unsubscribe = ctx.live.subscribe(() => {
    heard.push('changed');
  });

  ctx.openTab();

  unsubscribe();

  ctx.openTab();

  expect(heard).toStrictEqual(['changed']);
});
