import { isAbsolute, relative, sep } from 'node:path';
import { match } from 'ts-pattern';
import type { Refusal } from '../types.ts';
import { describeTargetRecovery } from './describe-target-recovery.ts';

// What the file system shows before the importer takes any lock or reads any database.
export interface PreflightFacts {
  readonly sourceDir: string;
  readonly sourceIsDirectory: boolean;
  readonly sourceFiles: readonly string[];

  // The source folder with every link resolved, or null when it does not exist.
  readonly sourceRealPath: string | null;

  // Database files and their journals that exist but are a link, a folder or anything else that
  // is not a plain file.
  readonly irregularFiles: readonly string[];

  // Sizes of the write-ahead logs and rollback journals beside each database, when present.
  readonly walBytes: Readonly<Record<string, number>>;
  readonly keyFileIsFile: boolean;
  readonly fingerprintIsFile: boolean;
  readonly targetPath: string;

  // True for anything at the target path, a dangling link included.
  readonly targetExists: boolean;

  // Files SQLite or the v2 store would read beside a new target, such as `<target>-wal`.
  readonly targetCompanions: readonly string[];
  readonly targetParentIsDirectory: boolean;

  // The target's folder with every link resolved, or null when it does not exist.
  readonly targetParentRealPath: string | null;
  readonly targetKeyFileIsFile: boolean;

  // The folder for the files' bytes, with every link resolved.
  readonly filesDir: string;

  // usable: empty, or not there yet in a folder that is.
  readonly filesDirState: 'usable' | 'holds-files' | 'no-folder' | 'no-parent';
}

const databaseFiles = ['nixie.db', 'keys.db'];

// The first reason the inputs cannot be imported, before anything is read or locked.
export function pickPreflightRefusal(facts: PreflightFacts): Refusal | null {
  if (!facts.sourceIsDirectory) {
    return { code: 'source-missing', detail: `${facts.sourceDir} is not a v1 data directory` };
  }

  const missing = databaseFiles.filter((name) => !facts.sourceFiles.includes(name));

  if (missing.length > 0) {
    return {
      code: 'source-incomplete',
      detail: `${facts.sourceDir} lacks ${missing.join(' and ')}; point --source at the stopped v1 data directory`,
    };
  }

  if (facts.irregularFiles.length > 0) {
    return {
      code: 'source-incomplete',
      detail: `${facts.irregularFiles.join(' and ')} in ${facts.sourceDir} is not a plain file; point --source at the stopped v1 data directory itself, not at links into it`,
    };
  }

  if (facts.sourceFiles.includes('restore-incomplete')) {
    return {
      code: 'source-restoring',
      detail: 'a v1 restore did not finish in the source; finish or redo the restore in v1 first',
    };
  }

  const unclean = Object.entries(facts.walBytes).filter(([, bytes]) => bytes > 0);

  if (unclean.length > 0) {
    return {
      code: 'source-unclean',
      detail: `${unclean.map(([name]) => name).join(' and ')} hold writes a fingerprint of the database files misses; start and stop v1 once so it checkpoints, then take a new fingerprint`,
    };
  }

  if (!facts.keyFileIsFile) {
    return {
      code: 'key-missing',
      detail: 'the --key-file is not a file; pass the v1 deployment key file',
    };
  }

  if (!facts.fingerprintIsFile) {
    return {
      code: 'fingerprint-missing',
      detail:
        'pass --fingerprint with sha256sum output of nixie.db and keys.db, taken right after the final v1 stopped',
    };
  }

  if (!facts.targetKeyFileIsFile) {
    return {
      code: 'key-missing',
      detail: 'the --target-key-file is not a file; pass the 32-byte v2 root key file',
    };
  }

  if (facts.targetExists) {
    return {
      code: 'target-exists',
      detail: describeTargetRecovery(facts.targetPath),
    };
  }

  if (facts.targetCompanions.length > 0) {
    return {
      code: 'target-exists',
      detail: `${facts.targetCompanions.join(', ')} already exist beside ${facts.targetPath}, left by SQLite or an interrupted import. ${describeTargetRecovery(facts.targetPath)}`,
    };
  }

  if (!facts.targetParentIsDirectory || facts.targetParentRealPath === null) {
    return {
      code: 'target-exists',
      detail: `the folder for ${facts.targetPath} does not exist; create it first`,
    };
  }

  if (facts.sourceRealPath === null || isInside(facts.sourceRealPath, facts.targetParentRealPath)) {
    return {
      code: 'target-in-source',
      detail: 'the target lies inside the v1 source; put it outside, so the source stays unchanged',
    };
  }

  if (isInside(facts.sourceRealPath, facts.filesDir)) {
    return {
      code: 'target-in-source',
      detail: `NIXIE_FILES_DIR names ${facts.filesDir}, which lies inside the v1 source; name a folder outside, so the source stays unchanged`,
    };
  }

  return match(facts.filesDirState)
    .with('usable', () => null)
    .with('holds-files', () => ({
      code: 'files-folder' as const,
      detail: `NIXIE_FILES_DIR names ${facts.filesDir}, which holds files already. If an interrupted import left them, empty the folder; if a nixie uses them, name another folder`,
    }))
    .with('no-folder', () => ({
      code: 'files-folder' as const,
      detail: `NIXIE_FILES_DIR names ${facts.filesDir}, which is no folder; name an empty folder, or one that doesn't exist yet`,
    }))
    .with('no-parent', () => ({
      code: 'files-folder' as const,
      detail: `NIXIE_FILES_DIR names ${facts.filesDir}, in a folder that does not exist; create that folder first`,
    }))
    .exhaustive();
}

function isInside(folder: string, path: string): boolean {
  const between = relative(folder, path);

  return (
    between === '' || (between !== '..' && !between.startsWith(`..${sep}`) && !isAbsolute(between))
  );
}
