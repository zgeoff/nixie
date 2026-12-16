// `bun install --frozen-lockfile` passes when bun.lock and the workspace folders disagree, so a
// removed feature or the removed migration/ folder can leave the lockfile behind. Returns one line
// per workspace that only one of them names.
export function collectLockFaults(
  lockFolders: readonly string[],
  packageFolders: readonly string[],
): string[] {
  const present = new Set(packageFolders);
  const locked = new Set(lockFolders);

  return [
    ...lockFolders
      .filter((folder) => folder !== '' && !present.has(folder))
      .map(
        (folder) =>
          `bun.lock names the workspace ${folder}, whose folder is gone; run bun install and commit bun.lock`,
      ),
    ...packageFolders
      .filter((folder) => !locked.has(folder))
      .map(
        (folder) =>
          `bun.lock does not name the workspace ${folder}; run bun install and commit bun.lock`,
      ),
  ];
}
