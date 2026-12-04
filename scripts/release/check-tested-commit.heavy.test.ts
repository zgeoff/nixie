import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { $ } from 'bun';

function setupTest() {
  return {
    run: (taggedSHA: string, testedSHA: string) =>
      $`${process.execPath} ${join(import.meta.dir, 'check-tested-commit.ts')}`
        .env({ TAGGED_SHA: taggedSHA, TESTED_SHA: testedSHA })
        .nothrow()
        .quiet(),
  };
}

test('it passes when release-please tagged the commit that the run tested', async () => {
  const ctx = setupTest();

  const result = await ctx.run('a1b2c3', 'a1b2c3');

  expect({ exitCode: result.exitCode, stdout: result.stdout.toString() }).toStrictEqual({
    exitCode: 0,
    stdout: '',
  });
});

test('it fails when release-please tagged an older commit than the run tested', async () => {
  const ctx = setupTest();

  const result = await ctx.run('a1b2c3', 'd4e5f6');

  expect({ exitCode: result.exitCode, stdout: result.stdout.toString() }).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringContaining(
      '::error::release-please tagged a1b2c3, and this run tested d4e5f6',
    ),
  });
});

test('it fails when the release outputs name no commit', async () => {
  const ctx = setupTest();

  const result = await ctx.run('', 'd4e5f6');

  expect(result.exitCode).toBe(1);
});
