import { expect, test } from 'bun:test';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import { collectMemberUses } from './collect-member-uses.ts';

async function setupTest() {
  const parser = await readOxcParser();

  return {
    collect: (source: string) => {
      const uses = collectMemberUses([parser.parseSync('shed.ts', source).program.body]);

      return { read: [...uses.read], set: [...uses.set] };
    },
  };
}

test.each([
  { title: 'a member access', source: 'bed.rows;', read: ['rows'], set: [] },
  { title: 'an optional one', source: 'bed?.rows;', read: ['rows'], set: [] },
  { title: 'a name in brackets', source: "bed['rows'];", read: ['rows'], set: [] },
  { title: 'a destructured name', source: 'const { rows: count } = bed;', read: ['rows'], set: [] },
  { title: 'a test for the name', source: "'rows' in bed;", read: ['rows'], set: [] },
  { title: 'an object with the key', source: 'dig({ rows: 3 });', read: [], set: ['rows'] },
  { title: 'a shorthand key', source: 'dig({ rows });', read: [], set: ['rows'] },
  { title: 'a method of an object', source: 'dig({ rows() {} });', read: [], set: ['rows'] },
  { title: 'an assignment', source: 'bed.rows = 3;', read: [], set: ['rows'] },
  { title: 'an addition', source: 'bed.rows += 3;', read: ['rows'], set: ['rows'] },
  { title: 'a count up', source: 'bed.rows++;', read: ['rows'], set: ['rows'] },
  { title: 'a method of a class', source: 'class Bed { rows() {} }', read: [], set: ['rows'] },
  {
    title: 'a value from another member',
    source: 'dig({ rows: bed.count });',
    read: ['count'],
    set: ['rows'],
  },
])('it counts $title', async (row) => {
  const ctx = await setupTest();

  expect(ctx.collect(row.source)).toStrictEqual({ read: [...row.read], set: [...row.set] });
});

test.each([
  { title: 'code that only passes a member on', source: 'dig({ rows: options.rows });' },
  { title: 'code that passes on an optional one', source: 'dig({ rows: options?.rows });' },
  { title: 'a type that declares a member', source: 'interface Bed { readonly rows: number }' },
  { title: 'the type of a member', source: "type Rows = Bed['rows'];" },
  { title: 'a key that is worked out', source: 'dig({ [rows]: 3 });' },
])('it counts nothing for $title', async (row) => {
  const ctx = await setupTest();

  expect(ctx.collect(row.source)).toStrictEqual({ read: [], set: [] });
});
