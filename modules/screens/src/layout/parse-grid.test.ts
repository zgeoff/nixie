import { expect, test } from 'bun:test';
import { parseGrid } from './parse-grid.ts';

test('it gives each region a span of 1 and no background when it leaves them out', () => {
  expect(
    parseGrid({
      columns: ['1fr', '2fr'],
      rows: ['1fr'],
      regions: [{ region: 'note', column: 1, row: 1 }],
    }),
  ).toStrictEqual({
    kind: 'grid',
    grid: {
      columns: ['1fr', '2fr'],
      rows: ['1fr'],
      regions: [{ region: 'note', column: 1, row: 1, columnSpan: 1, rowSpan: 1, background: null }],
    },
  });
});

test.each([
  [
    'a region that spans several tracks',
    [{ region: 'pond', column: 1, row: 1, columnSpan: 2, rowSpan: 2 }],
  ],
  ['a named background', [{ region: 'pond', column: 1, row: 1, background: 'teal' }]],
  ['a background as a number', [{ region: 'pond', column: 1, row: 1, background: '#0a1B2c' }]],
  ['no regions', []],
])('it takes %s', (_what, regions) => {
  expect(parseGrid({ columns: ['1fr', '1fr'], rows: ['1fr', '1fr'], regions }).kind).toBe('grid');
});

test('it takes a grid of 12 columns, 12 rows and 36 regions', () => {
  expect(
    parseGrid({
      columns: Array.from({ length: 12 }, () => '12fr'),
      rows: Array.from({ length: 12 }, () => '1fr'),
      regions: Array.from({ length: 36 }, (_unused, index) => ({
        region: `r${String(index)}`,
        column: (index % 12) + 1,
        row: Math.floor(index / 12) + 1,
      })),
    }).kind,
  ).toBe('grid');
});

test('it refuses 37 regions', () => {
  expect(
    parseGrid({
      columns: Array.from({ length: 12 }, () => '1fr'),
      rows: Array.from({ length: 4 }, () => '1fr'),
      regions: Array.from({ length: 37 }, (_unused, index) => ({
        region: `r${String(index)}`,
        column: (index % 12) + 1,
        row: Math.floor(index / 12) + 1,
      })),
    }),
  ).toStrictEqual({ kind: 'bad', reason: 'A layout takes up to 36 regions.' });
});

test.each([
  ['no columns', [], /1 to 12 columns/u],
  ['13 columns', Array.from({ length: 13 }, () => '1fr'), /1 to 12 columns/u],
  ['a track that is no whole number', ['1.5fr'], /1\.5fr is not one/u],
  ['a track of 13fr', ['13fr'], /13fr is not one/u],
])('it refuses %s', (_what, columns, reason) => {
  expect(parseGrid({ columns, rows: ['1fr'], regions: [] })).toStrictEqual({
    kind: 'bad',
    reason: expect.stringMatching(reason),
  });
});

test.each([
  [
    'a background of no known colour',
    [{ region: 'note', column: 1, row: 1, background: 'chartreuse' }],
    /chartreuse/u,
  ],
  ['a name with capitals', [{ region: 'Note', column: 1, row: 1 }], /Note is not 1 to 32/u],
  ['a name of 33 characters', [{ region: 'n'.repeat(33), column: 1, row: 1 }], /is not 1 to 32/u],
  [
    'a name used twice',
    [
      { region: 'note', column: 1, row: 1 },
      { region: 'note', column: 2, row: 1 },
    ],
    /note is used twice/u,
  ],
  ['a region outside the grid', [{ region: 'note', column: 3, row: 1 }], /does not sit inside/u],
  [
    'a span that leaves the grid',
    [{ region: 'note', column: 2, row: 1, columnSpan: 2 }],
    /does not sit inside/u,
  ],
  ['a column of 0', [{ region: 'note', column: 0, row: 1 }], /does not sit inside/u],
  [
    'two regions that overlap',
    [
      { region: 'note', column: 1, row: 1, columnSpan: 2 },
      { region: 'tides', column: 2, row: 1 },
    ],
    /note and tides overlap/u,
  ],
])('it refuses %s', (_what, regions, reason) => {
  expect(parseGrid({ columns: ['1fr', '1fr'], rows: ['1fr'], regions })).toStrictEqual({
    kind: 'bad',
    reason: expect.stringMatching(reason),
  });
});
