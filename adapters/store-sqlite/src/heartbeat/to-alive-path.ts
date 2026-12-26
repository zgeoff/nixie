// The file beside the store that holds when nixie was last alive.
export function toAlivePath(dataPath: string): string {
  return `${dataPath}.alive`;
}
