import { statSync } from 'node:fs';
import type { Stats } from 'node:fs';

export interface DataFileIssue {
  readonly reason: 'not-installed' | 'partial' | 'unreadable';
  readonly detail: string;
}

// Start never creates the data file, so a missing or empty file refuses before the store opens and
// stays as it was.
export function checkDataFile(dataPath: string): DataFileIssue | null {
  const stats = readStats(dataPath);

  if (stats instanceof Error) {
    return { reason: 'unreadable', detail: stats.message };
  }

  if (stats === undefined) {
    return { reason: 'not-installed', detail: `no store at ${dataPath}; run the install first` };
  }

  if (stats.size === 0) {
    return {
      reason: 'partial',
      detail: `the file at ${dataPath} is empty, left by an install or import that stopped part way; move the file aside and check what it holds before you run again`,
    };
  }

  return null;
}

// The error when the path leads nowhere, such as through a file or a folder this user can't enter.
function readStats(dataPath: string): Stats | Error | undefined {
  try {
    return statSync(dataPath, { throwIfNoEntry: false });
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }

    throw error;
  }
}
