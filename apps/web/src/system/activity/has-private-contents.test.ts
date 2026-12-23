import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { hasPrivateContents } from './has-private-contents.ts';

test.each<{ name: string; read: OutputOf<'kernel.result'>; expected: boolean }>([
  {
    name: 'an input that nixie closed',
    read: { result: null, input: { kind: 'private' }, card: null },
    expected: true,
  },
  {
    name: 'a result marked private',
    read: {
      result: { kind: 'done', actionID: 'a-1', value: null, isPrivate: true },
      input: { kind: 'present', value: {} },
      card: null,
    },
    expected: true,
  },
  {
    name: 'words that were forgotten',
    read: { result: null, input: { kind: 'forgotten' }, card: null },
    expected: false,
  },
])('it says $expected for $name', (row) => {
  expect(hasPrivateContents(row.read)).toBe(row.expected);
});
