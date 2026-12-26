import { expect, test } from 'bun:test';
import { parseTarget } from './parse-target.ts';

test.each([
  { text: 'studio/default', target: { daemon: 'studio', targetID: 'default' } },
  { text: 'studio/bench/left', target: { daemon: 'studio', targetID: 'bench/left' } },
  { text: 'studio', target: null },
  { text: 'studio/', target: null },
  { text: '/default', target: null },
])('it reads the machine $text', (row) => {
  expect(parseTarget(row.text)).toStrictEqual(row.target);
});
