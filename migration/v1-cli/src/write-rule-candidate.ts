import { closeSync, mkdirSync, openSync, rmdirSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { RULE_CANDIDATE_FILE } from './build-rule-candidate-options.ts';

// Creates the folder, which must not exist yet, so the candidate never lands in a folder nixie
// already reads rules from, nor over a file. Returns the file's path. A failed write removes only
// what this call created: the file it opened, then the folder, if nothing else came into it.
export function writeRuleCandidate(folder: string, text: string): string {
  mkdirSync(folder);

  const path = join(folder, RULE_CANDIDATE_FILE);

  try {
    writeNewFile(path, text);
  } catch (error) {
    removeEmptyFolder(folder);
    throw error;
  }

  return path;
}

function writeNewFile(path: string, text: string): void {
  const descriptor = openSync(path, 'wx', 0o600);

  try {
    writeSync(descriptor, text);
  } catch (error) {
    closeSync(descriptor);
    unlinkSync(path);
    throw error;
  }

  closeSync(descriptor);
}

function removeEmptyFolder(folder: string): void {
  try {
    rmdirSync(folder);
  } catch {
    // a folder something else wrote into stays, with what it holds
  }
}
