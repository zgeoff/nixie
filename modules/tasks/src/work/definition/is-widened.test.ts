import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildMockDefinition } from '../test-utils/build-mock-definition.ts';
import { isWidened } from './is-widened.ts';

test.each<{
  title: string;
  before: string[] | null;
  after: string[] | null;
  is: boolean;
}>([
  { title: 'a new tool', before: ['web'], after: ['web', 'notebook.read'], is: true },
  { title: 'a whole area in place of one tool', before: ['web.get'], after: ['web'], is: true },
  { title: 'every tool', before: ['web'], after: null, is: true },
  { title: 'one tool of its area', before: ['web'], after: ['web.get'], is: false },
  { title: 'fewer tools', before: ['web', 'notebook.read'], after: ['web'], is: false },
  { title: 'a list in place of every tool', before: null, after: ['web'], is: false },
])('it reads $title as widened: $is', (row) => {
  const [before, after] = [row.before, row.after].map((names) =>
    buildMockDefinition({
      actions: names?.map((name) => ({ name, source: 'nixie' as const })) ?? null,
    }),
  );

  invariant(before !== undefined && after !== undefined, 'there are two definitions');

  expect(isWidened(before, after)).toBe(row.is);
});

test('it reads a new account as widened', () => {
  const accounts = [{ type: 'mail.account', id: 'work' }];

  expect(isWidened(buildMockDefinition(), buildMockDefinition({ accounts }))).toBeTrue();
});
