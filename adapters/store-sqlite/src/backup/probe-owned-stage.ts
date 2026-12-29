import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { formatStageIdentity } from './format-stage-identity.ts';

export function probeOwnedStage(
  folder: string,
  marker: string,
  files: ReadonlySet<string>,
  stagedPath?: string,
): boolean {
  try {
    const identity = lstatSync(folder, { bigint: true, throwIfNoEntry: false });
    const mark = join(folder, marker);

    return (
      identity?.isDirectory() === true &&
      lstatSync(mark, { throwIfNoEntry: false })?.isFile() === true &&
      readFileSync(mark, 'utf8') ===
        formatStageIdentity(identity, stagedPath ?? realpathSync(folder)) &&
      readdirSync(folder, { withFileTypes: true }).every(
        (entry) => entry.isFile() && (entry.name === marker || files.has(entry.name)),
      )
    );
  } catch {
    return false;
  }
}
