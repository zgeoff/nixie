import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { $ } from 'bun';

function setupTest() {
  const folder = createTempDir('unit-group').path;
  const script = join(import.meta.dir, 'run-unit-group.ts');

  writeFileSync(join(folder, 'package.json'), JSON.stringify({ scripts: { test: 'bun list.ts' } }));

  writeFileSync(
    join(folder, 'list.ts'),
    'console.log(JSON.stringify(process.argv.slice(2).sort()))',
  );

  return { folder, script };
}

test.each([
  { group: 'apps', paths: ['./adapters', './apps'] },
  { group: 'checks', paths: ['./apps-extra', './list.ts', './package.json', './root.test.ts'] },
])('it passes the $group paths to the test runner', async (row) => {
  const ctx = setupTest();

  mkdirSync(join(ctx.folder, 'apps'));
  mkdirSync(join(ctx.folder, 'adapters'));
  mkdirSync(join(ctx.folder, 'apps-extra'));
  writeFileSync(join(ctx.folder, 'root.test.ts'), '');

  const paths = await $`bun ${ctx.script} ${row.group}`.cwd(ctx.folder).quiet().text();

  expect(paths.trim()).toBe(JSON.stringify(row.paths));
});

test.each(['apps', 'unknown'])('it refuses to run the whole suite for %s', async (group) => {
  const ctx = setupTest();

  const result = await $`bun ${ctx.script} ${group}`.cwd(ctx.folder).quiet().nothrow();

  expect([result.exitCode, result.stdout.toString()]).toStrictEqual([1, '']);
});

test('it fails the job when the tests fail', async () => {
  const ctx = setupTest();

  writeFileSync(join(ctx.folder, 'list.ts'), "console.log('failed once'); process.exit(7)");

  const result = await $`bun ${ctx.script} checks`.cwd(ctx.folder).quiet().nothrow();

  expect([result.exitCode, result.stdout.toString()]).toStrictEqual([7, 'failed once\n']);
});
