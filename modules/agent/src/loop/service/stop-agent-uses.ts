export function stopAgentUses(releases: readonly (() => void)[]): Promise<never[]> {
  for (const release of releases) {
    release();
  }

  return Promise.resolve([]);
}
