import { statSync } from 'node:fs';

export interface DataFileIssue {
  readonly reason: 'not-installed' | 'partial';
  readonly detail: string;
}

// Start never creates the data file, so a missing or empty file refuses before the store opens and
// stays as it was.
export function checkDataFile(dataPath: string): DataFileIssue | null {
  const stats = statSync(dataPath, { throwIfNoEntry: false });

  if (stats === undefined) {
    return { reason: 'not-installed', detail: `no store at ${dataPath}; run nixie install first` };
  }

  if (stats.size === 0) {
    return {
      reason: 'partial',
      detail: `the file at ${dataPath} is empty, left by an install or import that stopped part way; move the file aside and check what it holds before you run again`,
    };
  }

  return null;
}
