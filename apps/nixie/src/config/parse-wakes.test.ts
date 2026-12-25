import { expect, test } from 'bun:test';
import { parseWakes } from './parse-wakes.ts';

test.each([
  { value: 'waiting, ended', events: ['waiting', 'ended'] },
  { value: 'waiting ended waiting', events: ['waiting', 'ended'] },
  { value: 'none', events: [] },
  { value: 'waiting, asleep', events: null },
  { value: ' ', events: null },
])('it reads $value as $events', (row) => {
  expect(parseWakes(row.value)).toStrictEqual(row.events);
});
