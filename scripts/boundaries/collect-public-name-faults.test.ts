import { expect, test } from 'bun:test';
import { collectPublicNameFaults } from './collect-public-name-faults.ts';

test('it finds no fault in an entry that lists names with a user', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/index.ts',
          isForTests: false,
          hasStar: false,
          hasHidingTag: false,
        },
      ],
      { inProduct: [], anywhere: [] },
    ),
  ).toStrictEqual([]);
});

test('it refuses a name that no product code uses, and says what to do instead', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/index.ts',
          isForTests: false,
          hasStar: false,
          hasHidingTag: false,
        },
      ],
      { inProduct: [{ file: 'modules/shed/src/index.ts', name: 'rake' }], anywhere: [] },
    ),
  ).toStrictEqual([
    "modules/shed/src/index.ts exports rake, which no product code uses. Remove it from this file, and export it in the change that first uses it. A use in a test doesn't count: in the package's own tests, import the file that declares it, and export a helper for other packages' tests from ./test-utils",
  ]);
});

test('it refuses a test helper that nothing uses', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/test-utils/index.ts',
          isForTests: true,
          hasStar: false,
          hasHidingTag: false,
        },
      ],
      { inProduct: [], anywhere: [{ file: 'modules/shed/src/test-utils/index.ts', name: 'rake' }] },
    ),
  ).toStrictEqual([
    "modules/shed/src/test-utils/index.ts exports rake, which nothing uses. Remove it from this file. In the package's own tests, import the file that declares it",
  ]);
});

test('it takes a use in a test for a test helper', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/test-utils/index.ts',
          isForTests: true,
          hasStar: false,
          hasHidingTag: false,
        },
      ],
      { inProduct: [{ file: 'modules/shed/src/test-utils/index.ts', name: 'rake' }], anywhere: [] },
    ),
  ).toStrictEqual([]);
});

test('it keeps allowAll and AttemptContext with no user', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/index.ts',
          isForTests: false,
          hasStar: false,
          hasHidingTag: false,
        },
      ],
      {
        inProduct: [
          { file: 'modules/shed/src/index.ts', name: 'allowAll' },
          { file: 'modules/shed/src/index.ts', name: 'AttemptContext' },
        ],
        anywhere: [],
      },
    ),
  ).toStrictEqual([]);
});

test('it leaves out an unused name of a file that is no entry', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/index.ts',
          isForTests: false,
          hasStar: false,
          hasHidingTag: false,
        },
      ],
      { inProduct: [{ file: 'modules/shed/src/hose.ts', name: 'hose' }], anywhere: [] },
    ),
  ).toStrictEqual([]);
});

test('it refuses an entry with an export *', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/index.ts',
          isForTests: false,
          hasStar: true,
          hasHidingTag: false,
        },
      ],
      { inProduct: [], anywhere: [] },
    ),
  ).toStrictEqual([
    'modules/shed/src/index.ts has an "export *", which can make a name public without anyone noticing. Export each name by itself',
  ]);
});

test('it refuses an entry with a tag that hides a name', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/index.ts',
          isForTests: false,
          hasStar: false,
          hasHidingTag: true,
        },
      ],
      { inProduct: [], anywhere: [] },
    ),
  ).toStrictEqual([
    'modules/shed/src/index.ts has a comment with @public, @internal, @beta or @alias, which hides a name from this check. Remove the tag',
  ]);
});

test('it refuses a test helper that nothing uses, though it shares the name of a kept one', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/test-utils/index.ts',
          isForTests: true,
          hasStar: false,
          hasHidingTag: false,
        },
      ],
      {
        inProduct: [],
        anywhere: [{ file: 'modules/shed/src/test-utils/index.ts', name: 'allowAll' }],
      },
    ),
  ).toBeArrayOfSize(1);
});
