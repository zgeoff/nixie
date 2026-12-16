import { isRecord } from '@zgeoff/std';
import type { SkillsProblem } from '../types.ts';
import { SKILLS_LOCK_PATH } from './constants.ts';

export interface SkillsLockEntry {
  readonly source: string;
  readonly path: string;
  readonly commit: string;
  readonly contentHash: string;
}

export type SkillsLock = Readonly<Record<string, SkillsLockEntry>>;

export interface ParsedSkillsLock {
  readonly entries: SkillsLock;
  readonly problems: readonly SkillsProblem[];
}

// The skills that v1 vendored from a published repository, each with the hash its folder must keep.
// A lock with a problem checks no folder, since its entries can't be trusted.
export function parseSkillsLock(bytes: Uint8Array | undefined): ParsedSkillsLock {
  if (bytes === undefined) {
    return { entries: {}, problems: [] };
  }

  const parsed = parseJSON(new TextDecoder().decode(bytes));

  if (!isRecord(parsed)) {
    return {
      entries: {},
      problems: [{ path: SKILLS_LOCK_PATH, reason: 'the lock is not a JSON object' }],
    };
  }

  const problems = Object.entries(parsed).flatMap(([name, entry]) =>
    collectEntryProblems(entry).map((reason) => ({
      path: SKILLS_LOCK_PATH,
      reason: `${name}.${reason}`,
    })),
  );

  if (problems.length > 0) {
    return { entries: {}, problems };
  }

  const entries = Object.fromEntries(
    Object.entries(parsed).flatMap(([name, entry]) => (isLockEntry(entry) ? [[name, entry]] : [])),
  );

  return { entries, problems: [] };
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const ENTRY_FIELDS = ['source', 'path', 'commit', 'contentHash'];

function collectEntryProblems(entry: unknown): readonly string[] {
  if (!isRecord(entry)) {
    return ['source: write each entry as an object'];
  }

  const source = entry['source'];
  const path = entry['path'];
  const commit = entry['commit'];
  const contentHash = entry['contentHash'];

  return [
    ...(typeof source === 'string' && source.startsWith('https://') && URL.canParse(source)
      ? []
      : ['source: write an https URL']),
    ...(typeof path === 'string' && path.length > 0 ? [] : ['path: write the path of the skill']),
    ...(typeof commit === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(commit)
      ? []
      : ['commit: use the full commit SHA']),
    ...(typeof contentHash === 'string' && /^[0-9a-f]{64}$/u.test(contentHash)
      ? []
      : ['contentHash: use the hex SHA-256 of the skill folder']),
    ...Object.keys(entry)
      .filter((key) => !ENTRY_FIELDS.includes(key))
      .map((key) => `${key}: remove it; an entry holds only ${ENTRY_FIELDS.join(', ')}`),
  ];
}

function isLockEntry(entry: unknown): entry is SkillsLockEntry {
  return isRecord(entry) && collectEntryProblems(entry).length === 0;
}
