import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { codingModule } from './coding-module.tsx';

test('it leaves coding sessions alone when a file is erased', () => {
  expect(
    collectWatchedOperations(codingModule.watches ?? [], 'events.erased', 'files.file'),
  ).toStrictEqual([]);
});

test.each([
  ['coding.said', ['coding.list', 'coding.open', 'coding.read-service']],
  ['kernel.held', ['coding.open']],
  ['kernel.released', ['coding.open']],
  ['events.erased', ['coding.list', 'coding.open']],
])('it reads the pages again after %s', (kind, operations) => {
  expect<readonly string[]>(
    collectWatchedOperations(codingModule.watches ?? [], kind),
  ).toStrictEqual(operations);
});
