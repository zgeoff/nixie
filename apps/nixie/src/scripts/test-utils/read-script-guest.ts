import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeScriptGuest } from '@heynixie/script-process/write-guest';
import invariant from 'tiny-invariant';

const built: { guest: Promise<Uint8Array<ArrayBuffer>> | null } = { guest: null };

// The program that replays scripts, as the release build bundles it, built once per test process.
export function readScriptGuest(): Promise<Uint8Array<ArrayBuffer>> {
  built.guest ??= createGuestBuild();

  return built.guest;
}

async function createGuestBuild(): Promise<Uint8Array<ArrayBuffer>> {
  const outdir = await mkdtemp(join(tmpdir(), 'nixie-script-guest-'));

  try {
    const output = await writeScriptGuest(outdir);

    invariant(output.success, 'the script guest did not build');

    const bytes = await Bun.file(join(outdir, 'script-guest.js')).arrayBuffer();

    return new Uint8Array(bytes);
  } finally {
    await rm(outdir, { recursive: true, force: true });
  }
}
