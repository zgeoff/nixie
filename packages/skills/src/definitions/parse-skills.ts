import { isRecord } from '@zgeoff/std';
import type { ParsedSkills, SkillsProblem } from '../types.ts';
import { checkSkillFolder } from './check-skill-folder.ts';
import type { SkillFolder } from './check-skill-folder.ts';
import { MANIFEST_PATH, MAX_TOTAL_BYTES, SKILLS_LOCK_PATH } from './constants.ts';
import { parseSkillsLock } from './parse-skills-lock.ts';
import type { SkillsLock } from './parse-skills-lock.ts';
import { resolveCoveredTools } from './resolve-covered-tools.ts';

// Refuses the folder when any skill, the lock or the manifest's skills list fails a check, as v1
// did, so a broken skill never reaches the model half-read.
export function parseSkills(
  files: ReadonlyMap<string, Uint8Array>,
  manifest: string | undefined,
  tools: readonly string[],
): ParsedSkills {
  const lock = parseSkillsLock(files.get(SKILLS_LOCK_PATH));
  const split = splitSkillFolders(files);

  const checked = [...split.folders]
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([name, folder]) => checkSkillFolder(name, folder, lock.entries));

  const names = checked.flatMap((check) => (check.skill === null ? [] : [check.skill.name]));
  const listed = parseListedSkills(manifest, names);

  const problems = [
    ...lock.problems,
    ...split.problems,
    ...collectOrphanedEntries(lock.entries, split.folders),
    ...checked.flatMap((check) => check.problems),
    ...listed.problems,
  ];

  if (problems.length > 0) {
    return { kind: 'refused', problems };
  }

  const resolved = checked
    .flatMap((check) => (check.skill === null ? [] : [check.skill]))
    .filter((skill) => listed.names.includes(skill.name))
    .map((skill) => resolveCoveredTools(skill, tools));

  return {
    kind: 'parsed',
    skills: resolved.map((entry) => entry.skill),
    warnings: [...listed.warnings, ...resolved.flatMap((entry) => entry.warnings)],
  };
}

interface SplitFolders {
  readonly folders: ReadonlyMap<string, SkillFolder>;
  readonly problems: readonly SkillsProblem[];
}

// v1 read no path with a part that starts with a dot, so its hash leaves such files out too.
function splitSkillFolders(files: ReadonlyMap<string, Uint8Array>): SplitFolders {
  const folders = new Map<string, Map<string, Uint8Array>>();

  const problems: SkillsProblem[] = [];

  for (const [path, bytes] of files) {
    const [root, name, ...rest] = path.split('/');

    if (
      root !== 'skills' ||
      name === undefined ||
      path === SKILLS_LOCK_PATH ||
      path.split('/').some((part) => part.startsWith('.'))
    ) {
      continue;
    }

    if (rest.length === 0) {
      problems.push({ path, reason: "a file under skills/ belongs in a skill's folder" });
      continue;
    }

    const folder = folders.get(name) ?? new Map<string, Uint8Array>();

    folder.set(rest.join('/'), bytes);
    folders.set(name, folder);
  }

  const totalBytes = [...files.values()].reduce((total, bytes) => total + bytes.byteLength, 0);

  return {
    folders,
    problems:
      totalBytes > MAX_TOTAL_BYTES
        ? [
            ...problems,
            {
              path: 'skills/',
              reason: `the files are past the ${String(MAX_TOTAL_BYTES)}-byte limit in all`,
            },
          ]
        : problems,
  };
}

interface ListedSkills {
  readonly names: readonly string[];
  readonly problems: readonly SkillsProblem[];
  readonly warnings: readonly SkillsProblem[];
}

// v1 named a skill that came with one of its own features as feature:name. This release ships no
// such skill, so the name is a warning, where an unknown name of the folder's is a problem.
function parseListedSkills(manifest: string | undefined, names: readonly string[]): ListedSkills {
  const fields = manifest === undefined ? {} : parseYAML(manifest);
  const listed = isRecord(fields) ? fields['skills'] : undefined;

  if (listed === undefined) {
    return { names, problems: [], warnings: [] };
  }

  if (!Array.isArray(listed) || !listed.every((name: unknown) => typeof name === 'string')) {
    return {
      names: [],
      problems: [{ path: MANIFEST_PATH, reason: 'skills must be a list of skill names' }],
      warnings: [],
    };
  }

  const unknown = [...new Set(listed)].filter((name) => !names.includes(name)).toSorted();

  return {
    names: listed,
    problems: unknown
      .filter((name) => !name.includes(':'))
      .map((name) => ({ path: MANIFEST_PATH, reason: `skills: no skill is named ${name}` })),
    warnings: unknown
      .filter((name) => name.includes(':'))
      .map((name) => ({
        path: MANIFEST_PATH,
        reason: `skills: ${name} came with a v1 feature, and this release has no such skill`,
      })),
  };
}

// A manifest that is not YAML is the instructions reader's to refuse, so it lists no skills here.
function parseYAML(text: string): unknown {
  try {
    return Bun.YAML.parse(text);
  } catch {
    return {};
  }
}

function collectOrphanedEntries(
  lock: SkillsLock,
  folders: ReadonlyMap<string, SkillFolder>,
): readonly SkillsProblem[] {
  return Object.keys(lock)
    .filter((name) => !folders.has(name))
    .toSorted()
    .map((name) => ({
      path: SKILLS_LOCK_PATH,
      reason: `${name}: no skill folder matches the entry`,
    }));
}
