import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULE_CANDIDATE_FILE } from './build-rule-candidate-options.ts';

// Creates the folder, which must not exist yet, so the candidate never lands in a folder nixie
// already reads rules from, nor over a file. Returns the file's path.
export function writeRuleCandidate(folder: string, text: string): string {
  mkdirSync(folder);

  const path = join(folder, RULE_CANDIDATE_FILE);

  writeFileSync(path, text, { flag: 'wx', mode: 0o600 });

  return path;
}
