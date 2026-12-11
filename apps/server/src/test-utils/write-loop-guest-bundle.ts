import { join } from 'node:path';

const repoDir = join(import.meta.dir, '..', '..', '..', '..');

// Writes the bundle that the loop guest's image runs into the folder, and gives the environment that
// names its entry file to a spawned nixie. The guest's own script writes it, so the server imports
// nothing of the guest.
export async function writeLoopGuestBundle(
  directory: string,
): Promise<{ readonly NIXIE_TEST_LOOP_BUNDLE: string }> {
  const outDir = join(directory, 'loop-guest');
  const script = join(repoDir, 'guests', 'loop', 'src', 'write-guest-bundle.ts');

  const written = Bun.spawn([process.execPath, script, '--out', outDir], {
    stdout: 'ignore',
    stderr: 'pipe',
  });

  const [exitCode, stderr] = await Promise.all([
    written.exited,
    new Response(written.stderr).text(),
  ]);

  if (exitCode !== 0) {
    throw new Error(`the loop guest's bundle failed to build: ${stderr}`);
  }

  return { NIXIE_TEST_LOOP_BUNDLE: join(outDir, 'main.js') };
}
