import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseRuleFiles } from './parse-rule-files.ts';
import type { ParsedRuleFiles } from './parse-rule-files.ts';

// Reads every .yaml and .yml file in the folder, as v1 read the rules folder of the definitions
// repository.
export function readRuleFiles(folder: string): ParsedRuleFiles {
  try {
    const names = readdirSync(folder).filter((name) => /\.ya?ml$/u.test(name));

    return parseRuleFiles(
      new Map(names.map((name) => [join(folder, name), readFileSync(join(folder, name), 'utf8')])),
    );
  } catch (error) {
    return {
      kind: 'refused',
      problems: [{ path: folder, reason: error instanceof Error ? error.message : String(error) }],
    };
  }
}
