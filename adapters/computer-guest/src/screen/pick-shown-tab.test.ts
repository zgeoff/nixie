import { expect, test } from 'bun:test';
import type { ReadTab } from './pick-shown-tab.ts';
import { pickShownTab } from './pick-shown-tab.ts';
import type { DesktopWindow } from './types.ts';

function setupTest() {
  const left: DesktopWindow = { id: '0x1', kind: 'browser', x: 0, y: 0, width: 600, height: 800 };

  const right: DesktopWindow = {
    id: '0x2',
    kind: 'browser',
    x: 640,
    y: 0,
    width: 600,
    height: 800,
  };

  const leftTab: ReadTab = {
    id: 't1',
    url: 'https://left.test/',
    title: 'Left',
    isVisible: true,
    pageTop: 85,
    left: 0,
    top: 0,
    width: 600,
    height: 800,
  };

  return { left, right, leftTab, rightTab: { ...leftTab, id: 't2', title: 'Right', left: 640 } };
}

test('it picks the tab whose title the window carries, whichever opened last', () => {
  const ctx = setupTest();
  const tabs = [ctx.leftTab, ctx.rightTab];

  expect([
    pickShownTab(ctx.left, [ctx.left], tabs, 'Left - Chromium'),
    pickShownTab(ctx.left, [ctx.left], tabs, 'Right - Chromium'),
  ]).toStrictEqual([ctx.leftTab, ctx.rightTab]);
});

test.each(['Left - Chromium', 'Someone else - Chromium', 'Left - more - Chromium', ''])(
  'it picks none for a window titled "%s" that 2 tabs or no tab could be',
  (title) => {
    const ctx = setupTest();
    const twin = { ...ctx.rightTab, title: 'Left' };

    expect(pickShownTab(ctx.left, [ctx.left], [ctx.leftTab, twin], title)).toBeNull();
  },
);

test('it matches a tab with no title by the address that the window shows for it', () => {
  const ctx = setupTest();
  const untitled = { ...ctx.leftTab, title: '' };

  expect(pickShownTab(ctx.left, [ctx.left], [untitled], 'left.test - Chromium')).toBe(untitled);
});

test('it gives each of 2 browser windows the tab that sits on it', () => {
  const ctx = setupTest();
  const windows = [ctx.left, ctx.right];
  const tabs = [ctx.leftTab, ctx.rightTab];

  expect([
    pickShownTab(ctx.left, windows, tabs, 'Left - Chromium'),
    pickShownTab(ctx.right, windows, tabs, 'Right - Chromium'),
  ]).toStrictEqual([ctx.leftTab, ctx.rightTab]);
});

test('it gives a browser window with no tab on it none, though another window has a tab', () => {
  const ctx = setupTest();

  expect(
    pickShownTab(ctx.right, [ctx.left, ctx.right], [ctx.leftTab], 'Left - Chromium'),
  ).toBeNull();
});

test('it gives none when 2 browser windows are equally near the tab', () => {
  const ctx = setupTest();
  const twin = { ...ctx.left, id: '0x3' };

  expect(pickShownTab(ctx.left, [ctx.left, twin], [ctx.leftTab], 'Left - Chromium')).toBeNull();
});

test('it gives none when the browser window shows no tracked tab', () => {
  const ctx = setupTest();

  expect(pickShownTab(ctx.left, [ctx.left], [], 'Left - Chromium')).toBeNull();
});

test('it gives none to a browser window that sits far from where the tab reports its window', () => {
  const ctx = setupTest();
  const moved = { ...ctx.leftTab, left: 200 };
  const untracked = { ...ctx.right, x: 340 };

  expect([
    pickShownTab(ctx.left, [ctx.left, untracked], [moved], 'Left - Chromium'),
    pickShownTab(untracked, [ctx.left, untracked], [moved], 'Left - Chromium'),
  ]).toStrictEqual([null, null]);
});

test('it gives none to any window when a browser window shows no tracked tab', () => {
  const ctx = setupTest();
  const untracked = { ...ctx.right, x: 200 };
  const scannedMidMove = { ...ctx.leftTab, left: 199 };

  expect([
    pickShownTab(ctx.left, [ctx.left, untracked], [scannedMidMove], 'Left - Chromium'),
    pickShownTab(untracked, [ctx.left, untracked], [scannedMidMove], 'Left - Chromium'),
  ]).toStrictEqual([null, null]);
});

test('it gives none when an untracked browser window sits close to the tab beside its own', () => {
  const ctx = setupTest();
  const tracked = { ...ctx.left, x: 0 };
  const untracked = { ...ctx.right, x: 20 };
  const tab = { ...ctx.leftTab, left: 19 };

  expect([
    pickShownTab(tracked, [tracked, untracked], [tab], 'Left - Chromium'),
    pickShownTab(untracked, [tracked, untracked], [tab], 'Left - Chromium'),
  ]).toStrictEqual([null, null]);
});
