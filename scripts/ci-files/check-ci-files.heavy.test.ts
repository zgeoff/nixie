import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readUnitTestReasons } from '../test-heavy/read-unit-test-reasons.ts';
import { checkCIFiles } from './check-ci-files.ts';

function setupTest() {
  const root = join(import.meta.dir, '..', '..');
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const main = read('.github/workflows/main.yml');

  return { root, main, noReasons: new Map<string, readonly string[]>() };
}

test('it finds no problem in the images job and the unit tests of the repo', async () => {
  const ctx = setupTest();

  const reasons = await readUnitTestReasons(ctx.root);

  expect(checkCIFiles(ctx.main, reasons)).toStrictEqual([]);
});

test('it names the image whose build step builds another Dockerfile', () => {
  const ctx = setupTest();

  const main = ctx.main.replace(
    'dockerfile: guests/fetch/Dockerfile',
    'dockerfile: guests/other/Dockerfile',
  );

  expect(checkCIFiles(main, ctx.noReasons)).toStrictEqual([
    'the fetch images step does not build guests/fetch/Dockerfile',
  ]);
});

test('it names a unit test that starts a server and keeps the plain name', () => {
  const ctx = setupTest();

  const reasons = new Map([['libs/a/src/serve.test.ts', ['starts a server']]]);

  expect(checkCIFiles(ctx.main, reasons)).toStrictEqual([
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

  expect(checkCIFiles(ctx.main, reasons)).toStrictEqual([]);
});

test.each([
  [
    'the release job lost its push condition',
    "github.event_name == 'push' && !contains(needs.*.result, 'failure')",
    "!contains(needs.*.result, 'failure')",
    'the release job does not run on a push only',
  ],
  [
    'the publish job lost its push condition',
    "github.event_name == 'push' && needs.release.outputs.releases_created ==\n      'true' && needs.release-images.result",
    "needs.release.outputs.releases_created ==\n      'true' && needs.release-images.result",
    'the publish job does not run on a push only',
  ],
  [
    'the release job stopped waiting for pack',
    '        shell-namespaces,\n        pack,\n      ]',
    '        shell-namespaces,\n      ]',
    'the release job does not need the pack job',
  ],
])('it names a fault when %s', (_title, from, to, fault) => {
  const ctx = setupTest();

  expect(ctx.main).toContain(from);
  expect(checkCIFiles(ctx.main.replace(from, to), ctx.noReasons)).toStrictEqual([fault]);
});
