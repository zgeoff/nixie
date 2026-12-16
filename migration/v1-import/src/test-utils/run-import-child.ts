// Runs one import in its own process for the interruption checks, and prints the outcome as JSON.
// argv: the import options as JSON.
import { runImport } from '../run/run-import.ts';
import type { ImportOptions } from '../run/types.ts';
import { createTestTarget } from './create-test-target.ts';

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
  typeof parsed.sourceDir === 'string' &&
  typeof parsed.keyFile === 'string' &&
  typeof parsed.fingerprintFile === 'string' &&
  typeof parsed.targetPath === 'string' &&
  typeof parsed.targetKeyFile === 'string'
    ? {
        sourceDir: parsed.sourceDir,
        keyFile: parsed.keyFile,
        fingerprintFile: parsed.fingerprintFile,
        targetPath: parsed.targetPath,
        targetKeyFile: parsed.targetKeyFile,
      }
    : null;

if (options === null) {
  throw new Error('pass the import options as JSON');
}

const outcome = await runImport(options, [], createTestTarget());

process.stdout.write(`${JSON.stringify(outcome)}\n`);
