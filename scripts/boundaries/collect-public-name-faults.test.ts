import { expect, test } from 'bun:test';
import { collectPublicNameFaults } from './collect-public-name-faults.ts';

test('it finds no fault in an entry that lists names with a user', () => {
  expect(
    collectPublicNameFaults(
      [{ file: 'modules/shed/src/index.ts', source: "export { rake } from './rake.ts';\n" }],
      [],
    ),
  ).toStrictEqual([]);
});

test('it refuses a name that no product code uses, and says what to do instead', () => {
  expect(
    collectPublicNameFaults(
      [{ file: 'modules/shed/src/index.ts', source: "export { rake } from './rake.ts';\n" }],
      [{ file: 'modules/shed/src/index.ts', name: 'rake' }],
    ),
  ).toStrictEqual([
    "modules/shed/src/index.ts exports rake, which no product code uses. Remove it from this file, and export it in the change that first uses it. A use in a test doesn't count: in the package's own tests, import the file that declares it, and export a helper for other packages' tests from ./test-utils",
  ]);
});

test('it keeps allowAll and AttemptContext with no user', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/index.ts',
          source: "export { allowAll } from './allow-all.ts';\n",
        },
      ],
      [
        { file: 'modules/shed/src/index.ts', name: 'allowAll' },
        { file: 'modules/shed/src/index.ts', name: 'AttemptContext' },
      ],
    ),
  ).toStrictEqual([]);
});

test('it leaves out an unused name of a file that is no entry', () => {
  expect(
    collectPublicNameFaults(
      [{ file: 'modules/shed/src/index.ts', source: "export { rake } from './rake.ts';\n" }],
      [{ file: 'modules/shed/src/hose.ts', name: 'hose' }],
    ),
  ).toStrictEqual([]);
});

test('it leaves out the names of a test-utils entry, which only tests use', () => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/test-utils/index.ts',
          source: "export { rake } from './rake.ts';\n",
        },
      ],
      [{ file: 'modules/shed/src/test-utils/index.ts', name: 'rake' }],
    ),
  ).toStrictEqual([]);
});

test.each([
  "export * from './tools.ts';",
  "export type * from './tools.ts';",
  "export * as tools from './tools.ts';",
  "export\n  * from './tools.ts';",
])('it refuses an entry with %j', (line) => {
  expect(
    collectPublicNameFaults(
      [
        {
          file: 'modules/shed/src/index.ts',
          source: `export { rake } from './rake.ts';\n${line}\n`,
        },
      ],
      [],
    ),
  ).toStrictEqual([
    'modules/shed/src/index.ts has an "export *", which can make a name public without anyone noticing. Export each name by itself',
  ]);
});
