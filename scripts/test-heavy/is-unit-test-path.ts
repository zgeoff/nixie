import rigConfig from '../../rig.config.ts';

const laneSuffixes = Object.values(rigConfig.lanes).flatMap((lane) =>
  lane.suffix === null ? [] : [lane.suffix],
);

// True for a test file that `rig unit` runs: not a lane's suffix, not under an `e2e/` folder, and
// not in a folder rig ignores.
export function isUnitTestPath(path: string): boolean {
  return (
    /\.test\.tsx?$/u.test(path) &&
    !laneSuffixes.some(
      (suffix) => path.endsWith(`${suffix}.test.ts`) || path.endsWith(`${suffix}.test.tsx`),
    ) &&
    !path.includes('/e2e/') &&
    !path.startsWith('research/') &&
    !path.startsWith('docs/design/')
  );
}
