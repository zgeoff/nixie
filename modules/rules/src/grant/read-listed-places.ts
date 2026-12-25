import type { WiredRead } from '@heynixie/kernel';
import { PLACE_LIST_NAME } from '../constants.ts';
import { readPlaces } from '../policy/read-places.ts';
import type { ListKeeper } from '../policy/types.ts';
import type { RuledPlace } from '../types.ts';
import { toPlaceEntry } from './to-place-entry.ts';

export interface ListedPlace {
  readonly line: string;
  readonly place: RuledPlace;
}

// A task's parsed places as an action would reach them, each with the lists that hold it, such as
// @blocked. A pattern or a whole kind stands for many places, so no list holds it.
export function readListedPlaces(
  wired: WiredRead,
  lines: readonly string[],
  lists: Readonly<Record<string, ListKeeper>>,
): Promise<readonly ListedPlace[]> {
  return Promise.all(lines.map((line) => readListedPlace(wired, line, lists)));
}

async function readListedPlace(
  wired: WiredRead,
  line: string,
  lists: Readonly<Record<string, ListKeeper>>,
): Promise<ListedPlace> {
  const entry = toPlaceEntry(line);
  const id = entry.in?.[0] ?? '*';

  if (PLACE_LIST_NAME.test(id)) {
    return { line, place: { kind: entry.kind, id, lists: [{ name: id, sinceSeq: 0 }] } };
  }

  if (id.includes('*')) {
    return { line, place: { kind: entry.kind, id } };
  }

  const [place = { kind: entry.kind, id }] = await readPlaces(
    wired,
    [{ kind: entry.kind, id }],
    lists,
  );

  return { line, place };
}
