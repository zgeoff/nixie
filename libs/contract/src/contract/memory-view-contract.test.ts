import { expect, test } from 'bun:test';
import { readDeclaredStatus } from '../test-utils/read-declared-status';
import { readInputSchema } from '../test-utils/read-input-schema';
import { memoryViewContract } from './memory-view-contract';

test('it refuses a retirement without its client action ID', () => {
  expect(
    readInputSchema(memoryViewContract.retire, 'retire').safeParse({ itemID: 'item-a', version: 2 })
      .error?.issues,
  ).toPartiallyContain({ path: ['clientActionID'] });
});

test('it refuses a pin without the version the view showed', () => {
  expect(
    readInputSchema(memoryViewContract.pin, 'pin').safeParse({
      clientActionID: '5f2c7a14-8e3b-4c9d-a1f0-6b2e9d3c7a85',
      isPinned: true,
      itemID: 'item-a',
    }).error?.issues,
  ).toPartiallyContain({ path: ['version'] });
});

test('it declares a missing session, a store not started, a reused ID, a missing item, a stale version and a wrong state for a restore', () => {
  expect(memoryViewContract.restore['~orpc'].errorMap).toContainAllKeys([
    'UNAUTHORIZED',
    'MEMORY_NOT_STARTED',
    'CLIENT_ACTION_ID_REUSED',
    'MEMORY_ITEM_NOT_FOUND',
    'STALE_VERSION',
    'WRONG_STATE',
  ]);
});

test('it refuses an undo without the version the notice showed', () => {
  expect(
    readInputSchema(memoryViewContract.undo, 'undo').safeParse({
      clientActionID: '5f2c7a14-8e3b-4c9d-a1f0-6b2e9d3c7a85',
      itemID: 'item-a',
    }).error?.issues,
  ).toPartiallyContain({ path: ['version'] });
});

test('it declares a reused ID, a stale version, a full pinned core and a removed version for an undo', () => {
  expect(memoryViewContract.undo['~orpc'].errorMap).toContainAllKeys([
    'UNAUTHORIZED',
    'MEMORY_NOT_STARTED',
    'CLIENT_ACTION_ID_REUSED',
    'MEMORY_ITEM_NOT_FOUND',
    'STALE_VERSION',
    'WRONG_STATE',
    'PINNED_CORE_FULL',
    'VERSION_REMOVED',
  ]);
});

test('it refuses a keep without its client action ID', () => {
  expect(
    readInputSchema(memoryViewContract.keep, 'keep').safeParse({ itemID: 'item-a', version: 1 })
      .error?.issues,
  ).toPartiallyContain({ path: ['clientActionID'] });
});

test('it refuses a list of notices without a thread', () => {
  expect(
    readInputSchema(memoryViewContract.listNotices, 'listNotices').safeParse({ thread: '' }).error
      ?.issues,
  ).toPartiallyContain({ path: ['thread'] });
});

test('it declares a full pinned core for a pin', () => {
  expect(memoryViewContract.pin['~orpc'].errorMap).toContainKey('PINNED_CORE_FULL');
});

test('it answers a stale version with 409', () => {
  expect(readDeclaredStatus(memoryViewContract.retire, 'STALE_VERSION')).toBe(409);
});

test('it declares a missing session and a store not started for a search', () => {
  expect(memoryViewContract.findItems['~orpc'].errorMap).toContainAllKeys([
    'UNAUTHORIZED',
    'MEMORY_NOT_STARTED',
  ]);
});

test('it declares an unknown cursor for a page of items', () => {
  expect(memoryViewContract.listItems['~orpc'].errorMap).toContainKey('INVALID_CURSOR');
});

test('it declares a missing item for an item read', () => {
  expect(memoryViewContract.readItem['~orpc'].errorMap).toContainKey('MEMORY_ITEM_NOT_FOUND');
});
