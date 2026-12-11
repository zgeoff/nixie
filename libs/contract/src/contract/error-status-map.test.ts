import { expect, test } from 'bun:test';
import { COMMON_ERROR_STATUS_MAP } from '@orpc/client';
import { collectDeclaredCodes } from '../test-utils/collect-declared-codes';
import { contract } from './contract';
import { ERROR_STATUS_MAP } from './error-status-map';
import { hostContract } from './host-contract';

test('it holds a status for every code the two contracts declare', () => {
  const declared = [...collectDeclaredCodes(contract), ...collectDeclaredCodes(hostContract)];

  expect(declared.length).toBeGreaterThan(200);
  expect(declared.filter((code) => !Object.hasOwn(ERROR_STATUS_MAP, code))).toStrictEqual([]);
});

test('it holds no status for a code that neither contract nor oRPC declares', () => {
  const declared = new Set([
    ...collectDeclaredCodes(contract),
    ...collectDeclaredCodes(hostContract),
    ...Object.keys(COMMON_ERROR_STATUS_MAP),
  ]);

  expect(Object.keys(ERROR_STATUS_MAP).filter((code) => !declared.has(code))).toStrictEqual([]);
});

test('it keeps the status oRPC gives each of its own codes', () => {
  expect(ERROR_STATUS_MAP).toMatchObject(COMMON_ERROR_STATUS_MAP);
});

test('it holds an error status for every code', () => {
  expect(Object.values(ERROR_STATUS_MAP)).toSatisfyAll(
    (status: number) => Number.isInteger(status) && status >= 400 && status <= 599,
  );
});
