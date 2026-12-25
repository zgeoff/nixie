// What a refused restore left at the data path.
export function formatStoreState(dataPath: string, hasLive: boolean): string {
  return hasLive
    ? `the store at ${dataPath} stays as it was`
    : `there is still no store at ${dataPath}`;
}
