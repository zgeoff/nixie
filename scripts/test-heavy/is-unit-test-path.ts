// The file suffixes that name a lane other than unit, and the heavy lane's own.
export const laneSuffixes = [
  'browser',
  'agent-sdk',
  'bundle',
  'restic',
  'imp',
  'userns',
  'model-api',
  'gpt-live',
  'docker',
  'host',
  'heavy',
] as const;

const laneSuffixPattern = new RegExp(`\\.(${laneSuffixes.join('|')})\\.test\\.tsx?$`, 'u');

// True for a test file that `rig unit` runs: not a lane's suffix, not under an `e2e/` folder, and
// not in a folder rig ignores.
export function isUnitTestPath(path: string): boolean {
  return (
    /\.test\.tsx?$/u.test(path) &&
    !laneSuffixPattern.test(path) &&
    !path.includes('/e2e/') &&
    !path.startsWith('research/') &&
    !path.startsWith('docs/design/')
  );
}
