import { expect, test } from 'bun:test';
import { pickDeviceSurface } from './pick-device-surface';

test('#pickDeviceSurface draws a show over the layout', () => {
  const layout = {
    layoutID: 'ly3k7m2q9x',
    columns: ['1fr'],
    rows: ['1fr'],
    regions: [
      {
        name: 'note',
        column: 1,
        row: 1,
        columnSpan: 1,
        rowSpan: 1,
        background: null,
        shown: {
          shownID: 'sh3k7m2q9x',
          sequence: 4,
          content: { kind: 'markdown', markdown: 'Bins' } as const,
          untilMs: null,
        },
      },
    ],
  };

  expect(
    pickDeviceSurface({ kind: 'show', content: { kind: 'markdown', text: 'Visitors' } }, layout),
  ).toStrictEqual({ kind: 'blocks', blocks: [{ kind: 'markdown', text: 'Visitors' }] });
});

test('#pickDeviceSurface draws the layout while a region shows content', () => {
  const layout = {
    layoutID: 'ly3k7m2q9x',
    columns: ['1fr'],
    rows: ['1fr'],
    regions: [
      {
        name: 'note',
        column: 1,
        row: 1,
        columnSpan: 1,
        rowSpan: 1,
        background: null,
        shown: {
          shownID: 'sh3k7m2q9x',
          sequence: 4,
          content: { kind: 'markdown', markdown: 'Bins' } as const,
          untilMs: null,
        },
      },
    ],
  };

  expect(pickDeviceSurface({ kind: 'idle', scene: [] }, layout)).toStrictEqual({
    kind: 'layout',
    layout,
  });
});

test('#pickDeviceSurface draws the idle scene while every region is blank', () => {
  const layout = {
    layoutID: 'ly3k7m2q9x',
    columns: ['1fr'],
    rows: ['1fr'],
    regions: [
      { name: 'note', column: 1, row: 1, columnSpan: 1, rowSpan: 1, background: null, shown: null },
    ],
  };

  expect(
    pickDeviceSurface({ kind: 'idle', scene: [{ kind: 'markdown', text: 'Hello' }] }, layout),
  ).toStrictEqual({ kind: 'blocks', blocks: [{ kind: 'markdown', text: 'Hello' }] });
});
