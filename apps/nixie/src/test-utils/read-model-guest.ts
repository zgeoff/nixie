import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { buildModelGuest } from '../release/build-model-guest.ts';

const built: { guest: Promise<Uint8Array<ArrayBuffer>> | null } = { guest: null };

// The model guest as the release build bundles it, built once per test process and kept as bytes.
// Concurrent callers share one build.
export function readModelGuest(): Promise<Uint8Array<ArrayBuffer>> {
  built.guest ??= createGuestBuild();

  return built.guest;
}

async function createGuestBuild(): Promise<Uint8Array<ArrayBuffer>> {
  const outdir = await mkdtemp(join(tmpdir(), 'nixie-model-guest-'));

  try {
    const output = await buildModelGuest(outdir);

    invariant(output.success, 'the model guest did not build');

    const bytes = await Bun.file(join(outdir, 'model-guest.js')).arrayBuffer();

    return new Uint8Array(bytes);
  } finally {
    await rm(outdir, { recursive: true, force: true });
  }
}
