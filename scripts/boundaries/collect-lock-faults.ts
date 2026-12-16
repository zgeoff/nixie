// `bun install --frozen-lockfile` passes when bun.lock still names a workspace whose folder was
// deleted, so a removed feature or the removed migration/ folder can leave the lockfile behind.
// Returns one line per workspace that bun.lock names and the tree no longer holds.
export function collectLockFaults(
  lockFolders: readonly string[],
  packageFolders: readonly string[],
): string[] {
  const present = new Set(packageFolders);

  return lockFolders
    .filter((folder) => folder !== '' && !present.has(folder))
    .map(
      (folder) =>
        `bun.lock names the workspace ${folder}, whose folder is gone; run bun install and commit bun.lock`,
    );
}
