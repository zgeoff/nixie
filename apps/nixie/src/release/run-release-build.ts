import { join } from 'node:path';
import { writeReleaseBundle } from './write-release-bundle.ts';

const outdir = process.argv.at(2);
const command = process.argv.at(3) ?? join(import.meta.dir, '..', 'main.ts');

if (outdir === undefined) {
  process.stderr.write('usage: run-release-build.ts <outdir> [<command entry>]\n');
  process.exit(2);
}

const bundle = await writeReleaseBundle(outdir, command);

if (bundle.forbiddenInputs.length > 0) {
  process.stderr.write(
    `the release bundle holds test-only sources: ${bundle.forbiddenInputs.join(', ')}\n`,
  );

  process.exit(1);
}

process.stdout.write(
  `the release bundle holds ${bundle.files.join(', ')}, with no test-only source\n`,
);
