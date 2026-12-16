import type { ItemRow, Refused } from '../types.ts';

// A change names the version it read, so a change made from a stale read never lands.
export function pickVersionRefusal(
  item: string,
  row: ItemRow | undefined,
  version: number,
): Refused | undefined {
  if (row === undefined || row.state === 'forgotten') {
    return {
      kind: 'refused',
      code: 'NOT_FOUND',
      message: `no item ${item}; recall to find the item's ID`,
    };
  }

  if (row.version !== version) {
    return {
      kind: 'refused',
      code: 'STALE_VERSION',
      message: `item ${row.shortID} is at version ${row.version}, not ${version}; recall it and try again`,
    };
  }

  return undefined;
}
