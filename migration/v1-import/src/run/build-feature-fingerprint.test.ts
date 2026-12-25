import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLocalKeyRing } from '@heynixie/events';
import invariant from 'tiny-invariant';
import type { FeatureImporter } from '../extension/types.ts';
import { buildDigestFeature } from '../test-utils/build-digest-feature.ts';
import { createKernelTestTarget } from '../test-utils/create-kernel-test-target.ts';
import { createV1Source } from '../test-utils/create-v1-source.ts';
import { openTargetStore } from '../test-utils/open-target-store.ts';
import { runImport } from './run-import.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-import-fingerprint-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const files = await createV1Source(folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
  });

  const targetPath = join(folder, 'v2', 'nixie.db');
  const targetKeyFile = join(folder, 'root.key');

  mkdirSync(join(folder, 'v2'));
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  const kernel = createKernelTestTarget({
    build: () => ({ features: [buildDigestFeature()], services: [] }),
  });

  return {
    // Imports with the one importer, then starts the imported store as nixie start does.
    startImported: async (importer: FeatureImporter) => {
      const outcome = await runImport(
        { ...files, targetPath, targetKeyFile },
        [importer],
        kernel.target,
      );

      invariant(outcome.kind === 'imported', () => `no import: ${JSON.stringify(outcome)}`);

      const opened = await openTargetStore(targetPath);

      invariant(opened.kind === 'opened', 'the imported store opens');

      const started = await kernel.startImported(
        opened.store,
        openLocalKeyRing(new Uint8Array(32).fill(3)),
      );

      invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

      onTestFinished(async () => {
        await started.host.stop({ graceMs: 0 });
      });

      return started.host;
    },
  };
}

test('it gives an importer the digests that the started feature makes of the same texts', async () => {
  const ctx = await setupTest();

  const texts = ['robin@shop.example', 'bücher.example', 'a pear 🍐', ''];
  const staged: string[] = [];

  const host = await ctx.startImported({
    name: 'garden',
    tables: [],
    check: () => Promise.resolve([]),
    run: (_source, target) => {
      staged.push(...texts.map((text) => target.fingerprint('garden', text)));

      return Promise.resolve({ counts: {}, excluded: [], accounted: {} });
    },
    verify: () => Promise.resolve([]),
  });

  const owner = host.actors.get('owner');

  invariant(owner !== undefined, 'the import kept an owner');

  const digested = await Promise.all(
    texts.map((text) => host.capability(owner, ['garden.digest']).act('garden.digest', { text })),
  );

  expect(
    digested.map((result) => (result.kind === 'done' ? result.value : result.kind)),
  ).toStrictEqual(staged);
});
