import { writePinnedFiles } from './write-pinned-files.ts';

// The image build runs this on the encoder's model-files.txt. It exits 1 on a file whose SHA-256
// differs from the list, which fails the build.
const [listPath, outDir] = process.argv.slice(2);

if (listPath === undefined || outDir === undefined) {
  process.stderr.write('usage: run-pinned-download.ts <list> <outdir>\n');
  process.exit(2);
}

try {
  const listText = await Bun.file(listPath).text();
  const written = await writePinnedFiles(listText, outDir);

  process.stdout.write(`checked and wrote ${written.join(', ')}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
