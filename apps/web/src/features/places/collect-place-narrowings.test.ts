import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { collectPlaceNarrowings } from './collect-place-narrowings.ts';

test("it gathers each block and removal of the thread's agents in record order and skips other actions", () => {
  const larch = [{ type: 'threads.thread', id: 'larch-inbox' }];
  const aspen = [{ type: 'threads.thread', id: 'aspen-inbox' }];

  const narrowings = collectPlaceNarrowings(
    [
      buildMockActionRecord({
        id: 'action-block',
        operation: 'places.block',
        cause: larch,
        atMs: 2000,
        summary: {
          sentence: 'Block a place',
          fields: [
            { label: 'Place', value: 'tickets.example.com' },
            { label: 'Covers', value: 'tickets.example.com and every subdomain' },
          ],
        },
      }),
      buildMockActionRecord({ cause: larch }),
      buildMockActionRecord({
        id: 'action-remove',
        operation: 'places.remove',
        cause: aspen,
        atMs: 1000,
        summary: {
          sentence: 'Take a place off the list',
          fields: [
            { label: 'Place', value: 'sam@example.org' },
            { label: 'Name', value: 'Sam' },
          ],
        },
      }),
    ],
    ['larch-inbox', 'aspen-inbox'],
  );

  expect(narrowings).toStrictEqual([
    { key: 'action-block', atMs: 2000, place: 'tickets.example.com', isRemoved: false },
    { key: 'action-remove', atMs: 1000, place: 'sam@example.org', isRemoved: true },
  ]);
});

test.each([
  { title: 'that a rule refused', overrides: { result: 'denied' as const } },
  {
    title: 'of another thread',
    overrides: { cause: [{ type: 'threads.thread', id: 'conversation' }] },
  },
  {
    title: 'that another thread asked for from this one',
    overrides: {
      cause: [
        { type: 'threads.thread', id: 'larch-inbox' },
        { type: 'threads.thread', id: 'conversation' },
      ],
    },
  },
  { title: 'you made on the page', overrides: { cause: [] } },
  { title: 'whose words were forgotten', overrides: { summary: null } },
])('it skips a block $title', (row) => {
  const narrowings = collectPlaceNarrowings(
    [
      buildMockActionRecord({
        operation: 'places.block',
        cause: [{ type: 'threads.thread', id: 'larch-inbox' }],
        summary: { sentence: 'Block a place', fields: [{ label: 'Place', value: 'ads.example' }] },
        ...row.overrides,
      }),
    ],
    ['larch-inbox'],
  );

  expect(narrowings).toStrictEqual([]);
});
