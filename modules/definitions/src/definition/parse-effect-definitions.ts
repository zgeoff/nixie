import type { EffectOverride } from '@heynixie/policy/rules';
import { parseEffectOverrides } from '@heynixie/policy/rules';
import type { ToolRenameWarning } from '../types';
import { DefinitionsParseError } from '../utils/definitions-parse-error';
import { renameEffectTools } from './rename-effect-tools';

export interface EffectDefinitions {
  readonly effects: ReadonlyMap<string, EffectOverride>;
  readonly paths: ReadonlySet<string>;
  readonly toolRenames: readonly ToolRenameWarning[];
}

const effectFilePattern = /^effects\/.+\.ya?ml$/u;

export function parseEffectDefinitions(
  texts: ReadonlyMap<string, string>,
  partFiles: ReadonlySet<string>,
): EffectDefinitions {
  const files = new Map(
    [...texts].filter(([path]) => effectFilePattern.test(path) && !partFiles.has(path)),
  );

  const parsed = parseEffectOverrides(files);

  if (parsed.status === 'refused') {
    throw new DefinitionsParseError(parsed.problems);
  }

  const renamed = renameEffectTools(parsed.overrides, findToolFiles(parsed.overrides, files));

  return { effects: renamed.effects, paths: new Set(files.keys()), toolRenames: renamed.warnings };
}

// The first file, in path order, that holds a key for each tool.
function findToolFiles(
  overrides: ReadonlyMap<string, EffectOverride>,
  files: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> {
  const sorted = [...files].toSorted(([left], [right]) => (left < right ? -1 : 1));

  return new Map(
    [...overrides.keys()].flatMap((tool) => {
      const found = sorted.find(([, text]) => text.includes(tool));

      return found === undefined ? [] : [[tool, found[0]] as const];
    }),
  );
}
