// The image leaves out `.git`, so a running container cannot name its commit: the verify CLI's
// preview doctor compares these blob ids with the commit instead. It runs on Bun alone in
// the image, so it imports nothing.
const sourceFolders = ['adapters', 'apps', 'libs', 'modules', 'preview'];

const skippedSegments = new Set(['node_modules', 'dist']);

export async function writeSourceBlobs(root: string): Promise<void> {
  // the lock file, the package list and the other build inputs at the root
  await writeBlobs(root, '*');

  for (const folder of sourceFolders) {
    await writeBlobs(root, `${folder}/**`);
  }
}

async function writeBlobs(root: string, pattern: string): Promise<void> {
  const scan = new Bun.Glob(pattern).scan({ cwd: root, dot: true, onlyFiles: true });

  for await (const path of scan) {
    if (path.split('/').some((segment) => skippedSegments.has(segment))) {
      continue;
    }

    const bytes = await Bun.file(`${root}/${path}`).bytes();

    const hasher = new Bun.CryptoHasher('sha1');

    hasher.update(`blob ${bytes.length}\0`);
    hasher.update(bytes);
    console.log(`${hasher.digest('hex')} ${path}`);
  }
}

if (import.meta.main) {
  await writeSourceBlobs(process.argv[2] ?? '.');
}
