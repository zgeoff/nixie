import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStubBin, readStubCalls } from '@zgeoff/testing/bin';
import { $ } from 'bun';
import rootPackage from '../../package.json';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-start-impd-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const binPath = join(folder, 'bin');

  // PATH holds only the stand-ins' folder, so nothing reaches this machine's own sudo or curl.
  createStubBin(binPath, 'curl');

  const env = { PATH: binPath, RUNNER_TEMP: folder, GITHUB_ENV: join(folder, 'github-env') };

  return {
    env,
    binPath,
    run: (changes: Record<string, string | undefined> = {}) =>
      $`${process.execPath} ${join(import.meta.dir, 'start-impd.ts')}`
        .env({ ...env, ...changes })
        .nothrow()
        .quiet(),
  };
}

test("it installs the impd of nixie's client version and hands on its address, token and images", async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'sudo', {
    script: `#!/bin/bash
case "$*" in
  'cat /var/lib/imp/token') echo garden-key ;;
  'podman inspect '*) echo 10.88.0.3 ;;
esac
`,
  });

  const result = await ctx.run();

  const calls = readStubCalls(ctx.binPath);
  const [download] = calls;
  const imageCommands = calls.map((call) => call.argv).filter((argv) => argv.includes('impz'));

  expect({
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    downloaded: download?.argv.at(-1),
    imageCommands,
    handedOn: readFileSync(ctx.env.GITHUB_ENV, 'utf8'),
  }).toStrictEqual({
    exitCode: 0,
    stdout: '::add-mask::garden-key\n',
    downloaded: `https://raw.githubusercontent.com/zgeoff/impz/v${rootPackage.workspaces.catalog['@impz/client']}/deploy/bootstrap.sh`,
    imageCommands: ['nixie-test', 'nixie-test-next'].map((name) => [
      'podman',
      'exec',
      'imp-host',
      'impz',
      'images',
      'add',
      expect.stringMatching(/^[^@\s]+@sha256:[a-f0-9]{64}$/u),
      '--name',
      name,
    ]),
    handedOn: expect.stringMatching(
      /^NIXIE_IMP_TEST_URL=http:\/\/10\.88\.0\.3:7070\nNIXIE_IMP_TEST_TOKEN=garden-key\nNIXIE_IMP_TEST_IMAGE=nixie-test\nNIXIE_IMP_TEST_NEXT_IMAGE=nixie-test-next\nNIXIE_IMP_TEST_HOST_ADDRESSES=[\d.,]*\n$/u,
    ),
  });
});

test('it fails when the impd container has no address of its own', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'sudo', {
    script: `#!/bin/bash
case "$*" in
  'cat /var/lib/imp/token') echo garden-key ;;
esac
`,
  });

  const result = await ctx.run();

  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toInclude('the imp-host container has no address of its own');
});

test('it installs nothing outside a GitHub runner', async () => {
  const ctx = setupTest();

  createStubBin(ctx.binPath, 'sudo');

  const result = await ctx.run({ GITHUB_ENV: undefined });

  expect({ exitCode: result.exitCode, calls: readStubCalls(ctx.binPath) }).toStrictEqual({
    exitCode: 2,
    calls: [],
  });
});
