import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { collectPlaceNarrowings } from './collect-place-narrowings.ts';

test('it gathers each block and removal of the conversation in record order and skips other actions', () => {
  const conversation = [{ type: 'threads.thread', id: 'conversation' }];

  const narrowings = collectPlaceNarrowings([
    buildMockActionRecord({
      id: 'action-block',
      operation: 'places.block',
      cause: conversation,
      atMs: 2000,
      summary: {
        sentence: 'Block a place',
        fields: [
          { label: 'Place', value: 'tickets.example.com' },
          { label: 'Covers', value: 'tickets.example.com and every subdomain' },
        ],
      },
    }),
    buildMockActionRecord({ cause: conversation }),
    buildMockActionRecord({
      id: 'action-remove',
      operation: 'places.remove',
      cause: conversation,
      atMs: 1000,
      summary: {
        sentence: 'Take a place off the list',
        fields: [
          { label: 'Place', value: 'sam@example.org' },
          { label: 'Name', value: 'Sam' },
        ],
      },
    }),
  ]);

  expect(narrowings).toStrictEqual([
    { key: 'action-block', atMs: 2000, place: 'tickets.example.com', isRemoved: false },
    { key: 'action-remove', atMs: 1000, place: 'sam@example.org', isRemoved: true },
  ]);
});

test.each([
  { title: 'that a rule refused', overrides: { result: 'denied' as const } },
  {
    title: 'of another thread',
    overrides: { cause: [{ type: 'threads.thread', id: 'task-1' }] },
  },
  { title: 'you made on the page', overrides: { cause: [] } },
  { title: 'whose words were forgotten', overrides: { summary: null } },
])('it skips a block $title', (row) => {
  const narrowings = collectPlaceNarrowings([
    buildMockActionRecord({
      operation: 'places.block',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
      summary: { sentence: 'Block a place', fields: [{ label: 'Place', value: 'ads.example' }] },
      ...row.overrides,
    }),
  ]);

  expect(narrowings).toStrictEqual([]);
});
