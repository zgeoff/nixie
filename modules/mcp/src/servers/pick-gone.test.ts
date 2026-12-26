import { expect, test } from 'bun:test';
import { buildListedTool } from '../test-utils/build-connected-server.ts';
import { pickGone } from './pick-gone.ts';

function setupTest() {
  return {
    buildListing: (names: readonly string[], leftOut: readonly string[] = []) => ({
      tools: names.map((name) => buildListedTool({ name })),
      leftOut: leftOut.map((name) => ({ name, reason: 'too long' })),
      protocol: 'current' as const,
    }),
  };
}

test('it adds each tool that was dropped now to those dropped before, and takes back one that is listed again', () => {
  const ctx = setupTest();
  const before = { gone: ['graft', 'water'], listing: ctx.buildListing(['prune', 'dig']) };

  expect(pickGone(before, ctx.buildListing(['dig', 'water']))).toStrictEqual(['graft', 'prune']);
});

test('it counts a tool that is listed and left out as one that is there', () => {
  const ctx = setupTest();
  const before = { gone: [], listing: ctx.buildListing(['prune']) };

  expect(pickGone(before, ctx.buildListing([], ['prune']))).toStrictEqual([]);
});

test('it counts a dropped tool that nixie could not offer, and none that had no name', () => {
  const ctx = setupTest();
  const listing = ctx.buildListing([], ['prune the tree', 'a tool with no name']);

  expect(pickGone({ gone: [], listing }, ctx.buildListing([]))).toStrictEqual(['prune the tree']);
});

test('it keeps the 50 tools that were dropped last', () => {
  const ctx = setupTest();
  const older = Array.from({ length: 50 }, (_, index) => `old${index}`);
  const before = { gone: older, listing: ctx.buildListing(['prune']) };

  expect(pickGone(before, ctx.buildListing([]))).toStrictEqual([...older.slice(1), 'prune']);
});
