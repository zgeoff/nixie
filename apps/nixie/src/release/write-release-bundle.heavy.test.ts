import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import { writeReleaseBundle } from './write-release-bundle.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-bundle-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const outdir = join(folder, 'out');
  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const runBundle = (argv: readonly string[], env: Record<string, string>) => {
    const result = Bun.spawnSync([process.execPath, join(outdir, 'main.js'), ...argv], {
      env,
      cwd: folder,
    });

    return { exitCode: result.exitCode, stdout: result.stdout.toString() };
  };

  // Starts the bundled command as its own process, and kills it when the test ends.
  const spawnBundle = (argv: readonly string[], env: Record<string, string>) => {
    const child = Bun.spawn([process.execPath, join(outdir, 'main.js'), ...argv], {
      env,
      cwd: folder,
      stdout: 'pipe',
      stderr: 'pipe',
    });

    onTestFinished(async () => {
      child.kill('SIGKILL');

      await child.exited;
    });

    return child;
  };

  return {
    folder,
    outdir,
    runBundle,
    spawnBundle,
    env: { NIXIE_DATA_PATH: join(folder, 'nixie.db'), NIXIE_ROOT_KEY_PATH: rootKeyPath },
  };
}

test('it bundles the nixie command, its SQLite worker and the model guest, with no test-only source', async () => {
  const ctx = setupTest();

  const bundle = await writeReleaseBundle(ctx.outdir);

  expect(bundle).toStrictEqual({
    files: ['main.js', 'model-guest.js', 'sqlite-worker.js'],
    forbiddenInputs: [],
  });
});

test('it installs a store from the bundle outside the workspace', async () => {
  const ctx = setupTest();

  await writeReleaseBundle(ctx.outdir);

  expect(ctx.runBundle(['install'], ctx.env)).toStrictEqual({
    exitCode: 0,
    stdout: `installed ${ctx.env.NIXIE_DATA_PATH}\n`,
  });
});

test('it starts and serves from the bundle outside the workspace, and exits 0 on SIGTERM', async () => {
  const ctx = setupTest();

  await writeReleaseBundle(ctx.outdir);

  ctx.runBundle(['install'], ctx.env);

  const child = ctx.spawnBundle(['start'], { ...ctx.env, NIXIE_PORT: '0' });
  const reader = child.stdout.getReader();
  const seen = { text: '' };

  await waitFor(async () => {
    const chunk = await reader.read();

    seen.text += new TextDecoder().decode(chunk.value);

    expect(seen.text).toInclude('serving ');
  });

  child.kill('SIGTERM');

  const code = await child.exited;

  const rest = await new Response(
    new ReadableStream({
      pull: async (controller) => {
        const chunk = await reader.read();

        if (chunk.done) {
          controller.close();

          return;
        }

        controller.enqueue(chunk.value);
      },
    }),
  ).text();

  expect({
    code,
    stdout: (seen.text + rest).split('\n'),
    stderr: await new Response(child.stderr).text(),
  }).toStrictEqual({
    code: 0,
    stdout: [
      `running ${ctx.env.NIXIE_DATA_PATH}`,
      expect.stringMatching(/^serving http:\/\/127\.0\.0\.1:\d+$/u),
      'stopped',
      '',
    ],
    stderr: '',
  });
});

test('it writes the bundle from the build script the image runs, and names each file', () => {
  const ctx = setupTest();

  const result = Bun.spawnSync([
    process.execPath,
    join(import.meta.dir, 'run-release-build.ts'),
    ctx.outdir,
  ]);

  expect({ exitCode: result.exitCode, stdout: result.stdout.toString() }).toStrictEqual({
    exitCode: 0,
    stdout:
      'the release bundle holds main.js, model-guest.js, sqlite-worker.js, with no test-only source\n',
  });
});

test('it reads the model guest beside the bundled command, then reaches impd, when it starts with a model', async () => {
  const ctx = setupTest();

  await writeReleaseBundle(ctx.outdir);

  ctx.runBundle(['install'], ctx.env);

  writeFileSync(join(ctx.folder, 'impd.token'), 'garden-impd-token');
  writeFileSync(join(ctx.folder, 'model.key'), 'garden-model-key');

  expect(
    ctx.runBundle(['start'], {
      ...ctx.env,
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: join(ctx.folder, 'model.key'),
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: join(ctx.folder, 'impd.token'),
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    }),
  ).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringMatching(
      /^refused model: ECONNREFUSED: [^\n]*; check the NIXIE_MODEL, NIXIE_CODE_IMAGE and NIXIE_IMPD settings and their files, or unset NIXIE_MODEL_API to start nixie without a model\n$/u,
    ),
  });
});

test('it refuses the model, naming the guest file, when the bundle has no model guest beside the command', async () => {
  const ctx = setupTest();

  await writeReleaseBundle(ctx.outdir);

  ctx.runBundle(['install'], ctx.env);

  writeFileSync(join(ctx.folder, 'impd.token'), 'garden-impd-token');
  writeFileSync(join(ctx.folder, 'model.key'), 'garden-model-key');
  rmSync(join(ctx.outdir, 'model-guest.js'));

  expect(
    ctx.runBundle(['start'], {
      ...ctx.env,
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: join(ctx.folder, 'model.key'),
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: join(ctx.folder, 'impd.token'),
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    }),
  ).toStrictEqual({
    exitCode: 1,
    stdout: expect.stringContaining(
      `refused model: ENOENT: no such file or directory, open '${join(ctx.outdir, 'model-guest.js')}'`,
    ),
  });
});
