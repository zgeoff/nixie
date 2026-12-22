import { $ } from 'bun';

// `git check-ignore` exits 1 when it ignores none of the paths. `-z` keeps each path as it is, where
// git otherwise quotes a path that isn't plain ASCII, and works only with `--stdin`.
export async function readIgnoredPaths(
  root: string,
  paths: readonly string[],
): Promise<ReadonlySet<string>> {
  const input = Buffer.from(paths.join('\0'));

  const checked = await $`git -C ${root} check-ignore -z --stdin < ${input}`.quiet().nothrow();

  return new Set(
    checked.stdout
      .toString()
      .split('\0')
      .filter((path) => path !== ''),
  );
}
