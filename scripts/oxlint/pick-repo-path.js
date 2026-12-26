import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export function pickRepoPath(context) {
  return relative(repoRoot, context.physicalFilename ?? context.filename)
    .split(sep)
    .join('/');
}

// a place ending in / holds every file under that folder; any other place names one file
export function holdsPath(place, file) {
  return place.endsWith('/') ? file.startsWith(place) : file === place;
}
