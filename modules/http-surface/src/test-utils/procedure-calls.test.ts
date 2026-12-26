import { expect, test } from 'bun:test';
import { contract } from '@heynixie/contract';
import { procedureCalls } from './procedure-calls.ts';

test('it holds a call for every procedure of the contract, so a test over them leaves none out', () => {
  const procedures = Object.entries(contract).flatMap(([group, members]) =>
    Object.keys(members).map((name) => `${group}.${name}`),
  );

  expect(Object.keys(procedureCalls)).toIncludeSameMembers(procedures);
});
