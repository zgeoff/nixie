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
    title: 'Seeds',
    isVisible: true,
    pageTop: 85,
    left: 0,
    top: 0,
    width: 600,
    height: 800,
  };

  return { left, right, leftTab, rightTab: { ...leftTab, id: 't2', left: 640 } };
}

test('it picks the one visible tab of a window, whichever opened last', () => {
  const ctx = setupTest();
  const hidden = { ...ctx.leftTab, id: 't2', isVisible: false };

  expect([
    pickShownTab(ctx.left, [ctx.left], [ctx.leftTab, hidden]),
    pickShownTab(ctx.left, [ctx.left], [hidden, ctx.leftTab]),
  ]).toStrictEqual([ctx.leftTab, ctx.leftTab]);
});

test('it gives none when 2 tabs of one window read as visible', () => {
  const ctx = setupTest();

  expect(
    pickShownTab(ctx.left, [ctx.left], [ctx.leftTab, { ...ctx.leftTab, id: 't2' }]),
  ).toBeNull();
});

test('it gives each of 2 browser windows the tab that sits on it', () => {
  const ctx = setupTest();
  const windows = [ctx.left, ctx.right];
  const tabs = [ctx.leftTab, ctx.rightTab];

  expect([
    pickShownTab(ctx.left, windows, tabs),
    pickShownTab(ctx.right, windows, tabs),
  ]).toStrictEqual([ctx.leftTab, ctx.rightTab]);
});

test('it gives a browser window with no tab on it none, though another window has a tab', () => {
  const ctx = setupTest();

  expect(pickShownTab(ctx.right, [ctx.left, ctx.right], [ctx.leftTab])).toBeNull();
});

test('it gives none when 2 browser windows are equally near the tab', () => {
  const ctx = setupTest();
  const twin = { ...ctx.left, id: '0x3' };

  expect(pickShownTab(ctx.left, [ctx.left, twin], [ctx.leftTab, ctx.leftTab])).toBeNull();
});

test('it tells a window with a frame from one without, though both cover the display', () => {
  const ctx = setupTest();
  const framed = { ...ctx.left, id: '0x3', frame: { left: 1, right: 1, top: 18, bottom: 5 } };
  const popup = { ...ctx.leftTab, id: 't2', left: 1, top: 18, width: 598, height: 777 };
  const tabs = [ctx.leftTab, popup];

  expect([
    pickShownTab(ctx.left, [ctx.left, framed], tabs),
    pickShownTab(framed, [ctx.left, framed], tabs),
  ]).toStrictEqual([ctx.leftTab, popup]);
});

test('it gives none when the browser window shows no tracked tab', () => {
  const ctx = setupTest();

  expect(pickShownTab(ctx.left, [ctx.left], [])).toBeNull();
});

test('it gives none to a browser window that sits far from where the tab reports its window', () => {
  const ctx = setupTest();
  const moved = { ...ctx.leftTab, left: 200 };
  const untracked = { ...ctx.right, x: 340 };

  expect([
    pickShownTab(ctx.left, [ctx.left, untracked], [moved]),
    pickShownTab(untracked, [ctx.left, untracked], [moved]),
  ]).toStrictEqual([null, null]);
});

test('it gives none to any window when a browser window shows no tracked tab', () => {
  const ctx = setupTest();
  const untracked = { ...ctx.right, x: 200 };
  const scannedMidMove = { ...ctx.leftTab, left: 199 };

  expect([
    pickShownTab(ctx.left, [ctx.left, untracked], [scannedMidMove]),
    pickShownTab(untracked, [ctx.left, untracked], [scannedMidMove]),
  ]).toStrictEqual([null, null]);
});

test('it gives none when an untracked browser window sits close to the tab beside its own', () => {
  const ctx = setupTest();
  const tracked = { ...ctx.left, x: 0 };
  const untracked = { ...ctx.right, x: 20 };
  const tab = { ...ctx.leftTab, left: 19 };

  expect([
    pickShownTab(tracked, [tracked, untracked], [tab]),
    pickShownTab(untracked, [tracked, untracked], [tab]),
  ]).toStrictEqual([null, null]);
});
