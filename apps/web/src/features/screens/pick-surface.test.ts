import { expect, test } from 'bun:test';
import type { ScenePage } from '@heynixie/screen-page';
import invariant from 'tiny-invariant';
import { pickSurface } from './pick-surface.ts';

function setupTest() {
  const page: ScenePage = {
    shownID: 'shown-1',
    instanceID: 'wdi_1',
    widgetID: 'wdg_1',
    name: 'Tides',
    revision: 1,
    path: 'ticket/index.html',
    inputs: {},
    inputKey: 'key-1',
    events: null,
    sources: [],
  };

  const region = {
    region: 'main',
    column: 1,
    row: 1,
    columnSpan: 1,
    rowSpan: 1,
    background: null,
  };

  const grid = { columns: ['1fr'], rows: ['1fr'] };

  return {
    filled: { ...grid, regions: [{ ...region, page }] },
    blank: { ...grid, regions: [{ ...region, page: null }] },
  };
}

test('it covers a layout with a show', () => {
  const ctx = setupTest();
  const block = { kind: 'markdown' as const, text: 'Fire drill' };

  const surface = pickSurface({
    show: { shownID: 'shown-2', block },
    layout: ctx.filled,
    idle: [],
  });

  expect(surface).toStrictEqual({ kind: 'blocks', blocks: [block] });
});

test('it shows the layout over the idle scene', () => {
  const ctx = setupTest();
  const idle = [{ kind: 'markdown' as const, text: 'Good night' }];

  expect(pickSurface({ show: null, layout: ctx.filled, idle })).toStrictEqual({
    kind: 'layout',
  });
});

test('it shows the idle scene while every region is blank', () => {
  const ctx = setupTest();
  const idle = [{ kind: 'markdown' as const, text: 'Good night' }];

  expect(pickSurface({ show: null, layout: ctx.blank, idle })).toStrictEqual({
    kind: 'blocks',
    blocks: idle,
  });
});

test('it shows a layout whose region has a background and no page', () => {
  const ctx = setupTest();
  const [region] = ctx.blank.regions;

  invariant(region !== undefined, 'the layout has a region');

  const layout = { ...ctx.blank, regions: [{ ...region, background: 'navy' as const }] };

  expect(pickSurface({ show: null, layout, idle: [] })).toStrictEqual({ kind: 'layout' });
});
