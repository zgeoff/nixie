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
])('it passes the $group paths to the test runner', async (ctx) => {
  const fixture = setupTest();

  mkdirSync(join(fixture.folder, 'apps'));
  mkdirSync(join(fixture.folder, 'adapters'));
  mkdirSync(join(fixture.folder, 'apps-extra'));
  writeFileSync(join(fixture.folder, 'root.test.ts'), '');

  const paths = await $`bun ${fixture.script} ${ctx.group}`.cwd(fixture.folder).quiet().text();

  expect(paths.trim()).toBe(JSON.stringify(ctx.paths));
});

test.each(['apps', 'unknown'])('it refuses to run the whole suite for %s', async (group) => {
  const fixture = setupTest();

  const result = await $`bun ${fixture.script} ${group}`.cwd(fixture.folder).quiet().nothrow();

  expect(result.exitCode).not.toBe(0);
  expect(result.stdout.toString()).toBe('');
});

test('it fails the job when the tests fail', async () => {
  const fixture = setupTest();

  writeFileSync(join(fixture.folder, 'list.ts'), 'process.exit(1)');

  const result = await $`bun ${fixture.script} checks`.cwd(fixture.folder).quiet().nothrow();

  expect(result.exitCode).not.toBe(0);
});
