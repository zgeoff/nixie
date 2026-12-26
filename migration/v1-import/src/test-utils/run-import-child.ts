// Runs one import in its own process for the interruption checks, and prints the outcome as JSON.
// It stages on the real kernel, and the target stops at the point `V1_IMPORT_STOP_AT` names.
// argv: the import options as JSON.
import { runImport } from '../run/run-import.ts';
import type { ImportOptions } from '../run/types.ts';
import { createKernelTestTarget } from './create-kernel-test-target.ts';
import { createStoppingTarget } from './stop-points/create-stopping-target.ts';

const [optionsJSON = '{}'] = process.argv.slice(2);
const parsed: unknown = JSON.parse(optionsJSON);

const options: ImportOptions | null =
  typeof parsed === 'object' &&
  parsed !== null &&
  'sourceDir' in parsed &&
  'keyFile' in parsed &&
  'fingerprintFile' in parsed &&
  'targetPath' in parsed &&
  'targetKeyFile' in parsed &&
  'filesDir' in parsed &&
  typeof parsed.sourceDir === 'string' &&
  typeof parsed.keyFile === 'string' &&
  typeof parsed.fingerprintFile === 'string' &&
  typeof parsed.targetPath === 'string' &&
  typeof parsed.targetKeyFile === 'string' &&
  typeof parsed.filesDir === 'string'
    ? {
        sourceDir: parsed.sourceDir,
        keyFile: parsed.keyFile,
        fingerprintFile: parsed.fingerprintFile,
        targetPath: parsed.targetPath,
        targetKeyFile: parsed.targetKeyFile,
        filesDir: parsed.filesDir,
      }
    : null;

if (options === null) {
  throw new Error('pass the import options as JSON');
}

// An importer with an empty conversion, so the run opens the conversion window.
const converting = {
  name: 'synthetic',
  tables: [],
  check: () => Promise.resolve([]),
  run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
  convert: () => Promise.resolve({ applied: [], pending: [], unrepresentable: [] }),
  verify: () => Promise.resolve([]),
};

const outcome = await runImport(
  options,
  [converting],
  createStoppingTarget(createKernelTestTarget().target),
);

process.stdout.write(`${JSON.stringify(outcome)}\n`);
