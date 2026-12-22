import { $ } from 'bun';
import { servedRootFiles, servedSourceFolders } from './served-blobs-argv.ts';

// The committed files that the preview is built from. `-z` ends each entry with a NUL and keeps
// each path as it is, where git otherwise quotes a path that isn't plain ASCII.
export function readCommittedSources(root: string): Promise<string> {
  return $`git -C ${root} ls-tree -r -z HEAD -- ${servedRootFiles} ${servedSourceFolders}`
    .quiet()
    .text();
}
