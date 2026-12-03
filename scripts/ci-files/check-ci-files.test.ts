import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readUnitTestReasons } from '../test-heavy/read-unit-test-reasons.ts';
import type { CIFiles } from './check-ci-files.ts';
import { checkCIFiles } from './check-ci-files.ts';

function setupTest() {
  const root = join(import.meta.dir, '..', '..');
  const read = (path: string) => readFileSync(join(root, path), 'utf8');

  const files: CIFiles = {
    ci: read('.github/ci.yml'),
    pr: read('.github/workflows/pr.yml'),
    main: read('.github/workflows/main.yml'),
    packageJSON: read('package.json'),
  };

  return { root, files, noReasons: new Map<string, readonly string[]>() };
}

test('it finds no problem in the CI files and the unit tests of the repo', async () => {
  const ctx = setupTest();

  const reasons = await readUnitTestReasons(ctx.root);

  expect(checkCIFiles(ctx.files, reasons)).toStrictEqual([]);
});

test('it names a ci.yml script that package.json lacks', () => {
  const ctx = setupTest();
  const ci = ctx.files.ci.replace('  - deadcode\n', '  - no-such-script\n');

  expect(checkCIFiles({ ...ctx.files, ci }, ctx.noReasons)).toStrictEqual([
    'ci.yml lists the script no-such-script, which package.json lacks',
  ]);
});

test('it names a slow test that has no slow-tests entry', () => {
  const ctx = setupTest();
  const ci = ctx.files.ci.replace('  preview:\n', '  other:\n');

  expect(checkCIFiles({ ...ctx.files, ci }, ctx.noReasons)).toStrictEqual([
    'the slow test preview has no slow-tests entry in ci.yml',
    'the slow-tests entry other has no job in main.yml that pick-tests gates',
  ]);
});

test('it names a release job that does not run only on a push', () => {
  const ctx = setupTest();
  const main = ctx.files.main.replaceAll("github.event_name == 'push' && ", '');
  const problems = checkCIFiles({ ...ctx.files, main }, ctx.noReasons);

  expect(problems).toContain('the release job release does not run only on a push');
});

test.each([
  [
    'a parenthesised or',
    "(github.event_name == 'push' || github.event_name == 'workflow_dispatch') && ",
  ],
  ['a bare or', "github.event_name == 'push' || github.event_name == 'workflow_dispatch' || "],
  [
    'a bracket inside a string',
    "github.event_name == 'push' && github.ref != '(' || github.event_name == 'workflow_dispatch' || ",
  ],
] as const)(
  'it names a release job whose condition also allows a dispatch, with %s',
  (_name, term) => {
    const ctx = setupTest();

    const main = ctx.files.main.replace(
      /(?<before>\n  release:\n[\s\S]*?if: >-\n\s+\$\{\{ !cancelled\(\) && )github\.event_name == 'push' && /u,
      `$<before>${term}`,
    );

    expect(main).not.toBe(ctx.files.main);

    expect(checkCIFiles({ ...ctx.files, main }, ctx.noReasons)).toContain(
      'the release job release does not run only on a push',
    );
  },
);

test('it names the test job that the release job does not wait for', () => {
  const ctx = setupTest();
  const main = ctx.files.main.replace('        shell-namespaces,\n      ]', '      ]');

  expect(checkCIFiles({ ...ctx.files, main }, ctx.noReasons)).toStrictEqual([
    'the release job release does not need the job shell-namespaces',
  ]);
});

test('it names the image whose build step builds another Dockerfile', () => {
  const ctx = setupTest();

  const main = ctx.files.main.replace(
    'dockerfile: guests/fetch/Dockerfile',
    'dockerfile: guests/other/Dockerfile',
  );

  expect(checkCIFiles({ ...ctx.files, main }, ctx.noReasons)).toStrictEqual([
    'the fetch images step does not build guests/fetch/Dockerfile',
  ]);
});

test('it names a unit test that starts a server and keeps the plain name', () => {
  const ctx = setupTest();

  const reasons = new Map([['libs/a/src/serve.test.ts', ['starts a server']]]);

  expect(checkCIFiles(ctx.files, reasons)).toStrictEqual([
    'libs/a/src/serve.test.ts is a unit test that starts a server; rename it to .heavy.test.ts',
  ]);
});

test('it lets the four kept unit tests start a server', () => {
  const ctx = setupTest();

  const reasons = new Map([
    ['apps/server/src/utils/run-server-reset.test.ts', ['starts a server']],
    ['modules/api/src/image/create-images-procedures.test.ts', ['starts a server']],
    ['modules/api/src/live/collect-module-record-topic-maps.test.ts', ['starts a server']],
    ['modules/devices/src/api/create-device-procedures.test.ts', ['starts a server']],
  ]);

  expect(checkCIFiles(ctx.files, reasons)).toStrictEqual([]);
});
