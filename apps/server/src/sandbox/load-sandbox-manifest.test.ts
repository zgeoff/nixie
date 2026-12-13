import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSandboxManifest } from './load-sandbox-manifest';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-manifest-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return { path: join(directory, 'sandbox-manifest.json') };
}

test('it names each image by its key and the head of its digest', async () => {
  const ctx = await setupTest();

  await writeFile(
    ctx.path,
    JSON.stringify({
      conversation: `ghcr.io/example/nixie-conversation@sha256:${'0123456789ab'.repeat(5)}0123`,
      fetch: `ghcr.io/example/nixie-fetch@sha256:${'f'.repeat(64)}`,
    }),
  );

  const images = await loadSandboxManifest(ctx.path);

  expect(images).toStrictEqual({
    conversation: {
      name: 'nixie-conversation-0123456789ab',
      ref: `ghcr.io/example/nixie-conversation@sha256:${'0123456789ab'.repeat(5)}0123`,
    },
    fetch: {
      name: 'nixie-fetch-ffffffffffff',
      ref: `ghcr.io/example/nixie-fetch@sha256:${'f'.repeat(64)}`,
    },
  });
});

test('it refuses an image pinned by tag alone', async () => {
  const ctx = await setupTest();

  await writeFile(
    ctx.path,
    JSON.stringify({
      conversation: `ghcr.io/example/nixie-conversation@sha256:${'a'.repeat(64)}`,
      fetch: 'ghcr.io/example/nixie-fetch:0.1.0',
    }),
  );

  expect(loadSandboxManifest(ctx.path)).rejects.toThrow(
    `nixie refuses the sandbox manifest in ${ctx.path}:\nfetch: an image reference pinned by digest`,
  );
});

test('it loads a manifest that lacks an image', async () => {
  const ctx = await setupTest();

  await writeFile(
    ctx.path,
    JSON.stringify({ conversation: `ghcr.io/example/nixie-conversation@sha256:${'a'.repeat(64)}` }),
  );

  const images = await loadSandboxManifest(ctx.path);

  expect(images).toStrictEqual({
    conversation: {
      name: 'nixie-conversation-aaaaaaaaaaaa',
      ref: `ghcr.io/example/nixie-conversation@sha256:${'a'.repeat(64)}`,
    },
  });
});

test('it refuses a key that is no image key', async () => {
  const ctx = await setupTest();

  await writeFile(
    ctx.path,
    JSON.stringify({ desktop: `ghcr.io/example/nixie-desktop@sha256:${'a'.repeat(64)}` }),
  );

  expect(loadSandboxManifest(ctx.path)).rejects.toThrow('nixie refuses the sandbox manifest');
});

test('it tells the operator to remove the codex image from the manifest', async () => {
  const ctx = await setupTest();

  await writeFile(
    ctx.path,
    JSON.stringify({ codex: `registry.test/guest@sha256:${'b'.repeat(64)}` }),
  );

  expect(loadSandboxManifest(ctx.path)).rejects.toThrow(
    'codex: remove the codex key from the sandbox manifest',
  );
});
