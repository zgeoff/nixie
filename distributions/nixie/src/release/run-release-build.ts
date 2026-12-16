import { writeReleaseBundle } from './write-release-bundle.ts';

const outdir = process.argv.at(2);

if (outdir === undefined) {
  process.stderr.write('usage: run-release-build.ts <outdir>\n');
  process.exit(2);
}

const bundle = await writeReleaseBundle(outdir);

if (bundle.forbiddenInputs.length > 0) {
  process.stderr.write(
    `the release bundle holds test-only sources: ${bundle.forbiddenInputs.join(', ')}\n`,
  );

  process.exit(1);
}

process.stdout.write(
  `the release bundle holds ${bundle.files.join(', ')}, with no test-only source\n`,
);
