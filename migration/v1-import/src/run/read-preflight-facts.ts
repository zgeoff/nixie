import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { PreflightFacts } from '../source/pick-preflight-refusal.ts';
import type { ImportOptions } from './types.ts';

const databaseFiles = ['nixie.db', 'keys.db'];

// SQLite reads `-wal`, `-shm` and `-journal` beside a database, and the v2 store locks `-lock`.
const companionSuffixes = ['-wal', '-shm', '-journal', '-lock'];

export function readPreflightFacts(options: ImportOptions): PreflightFacts {
  const sourceIsDirectory = probeDirectory(options.sourceDir);
  const sourceFiles = sourceIsDirectory ? readdirSync(options.sourceDir) : [];
  const target = resolve(options.targetPath);
  const targetParent = dirname(target);
  const targetParentIsDirectory = probeDirectory(targetParent);
  const journals = sourceFiles.filter((name) => name.endsWith('-wal') || name.endsWith('-journal'));
  const targetSiblings = targetParentIsDirectory ? readdirSync(targetParent) : [];

  return {
    sourceDir: options.sourceDir,
    sourceIsDirectory,
    sourceFiles,
    sourceRealPath: sourceIsDirectory ? realpathSync(options.sourceDir) : null,
    irregularFiles: [
      ...databaseFiles.filter((name) => sourceFiles.includes(name)),
      ...journals,
    ].filter((name) => !lstatSync(join(options.sourceDir, name)).isFile()),
    walBytes: Object.fromEntries(
      journals.flatMap((name) => {
        const stats = lstatSync(join(options.sourceDir, name));

        return stats.isFile() ? [[name, stats.size]] : [];
      }),
    ),
    keyFileIsFile: probeFile(options.keyFile),
    fingerprintIsFile: probeFile(options.fingerprintFile),
    targetPath: target,
    targetExists: targetSiblings.includes(basename(target)),
    targetCompanions: targetSiblings.filter((name) =>
      companionSuffixes.some((suffix) => name === `${basename(target)}${suffix}`),
    ),
    targetParentIsDirectory,
    targetParentRealPath: targetParentIsDirectory ? realpathSync(targetParent) : null,
    targetKeyFileIsFile: probeFile(options.targetKeyFile),
    filesDir: options.filesDir,
    filesDirState: readFilesDirState(options.filesDir),
  };
}

export function probeDirectory(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

function probeFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

function readFilesDirState(filesDir: string): PreflightFacts['filesDirState'] {
  if (probeDirectory(filesDir)) {
    return readdirSync(filesDir).length === 0 ? 'usable' : 'holds-files';
  }

  // lstat sees a dangling link, which a write would fail on.
  if (lstatSync(filesDir, { throwIfNoEntry: false }) !== undefined) {
    return 'no-folder';
  }

  return probeDirectory(dirname(filesDir)) ? 'usable' : 'no-parent';
}
