import type { JsonObject, WriteTx } from '@heynixie/kernel';
import { SEEN_KIND } from '../constants.ts';
import type { GoogleScope, ItemType } from '../types.ts';
import { buildItemDigest } from './build-item-digest.ts';
import { readItemRow } from './read-item-row.ts';

export interface SeenItem<Type extends ItemType = ItemType> {
  readonly type: Type;
  readonly accountID: string;
  readonly googleID: string;

  // Changes whenever something that a card shows of the item changes.
  readonly version: string;

  // What a card needs, and other IDs of Google's. Never the body of a mail or a file.
  readonly facts: JsonObject;
}

// Keeps what a card needs of an item that nixie shows, and returns the item's ID, which stays the same
// for as long as you don't forget the item. An unchanged item is written again only in the second half
// of the time its words are kept.
export async function writeSeen<const Type extends ItemType>(
  tx: WriteTx<GoogleScope>,
  item: SeenItem<Type>,
  keepSeenMs: number,

  // The ID that nixie gave the item before Google had it.
  givenID?: string,
): Promise<string> {
  const digest = buildItemDigest(tx, item);

  const row = await readItemRow(tx, digest);

  if (
    row !== null &&
    row.event_id !== null &&
    row.version === item.version &&
    tx.nowMs - row.shown_at_ms < keepSeenMs / 2
  ) {
    return row.item_id;
  }

  const id = row === null ? givenID : await readKeptID(tx, item.type, row.item_id);
  const subject = id === undefined ? tx.newSubject(item.type) : { type: item.type, id };

  await tx.append({
    kind: SEEN_KIND,
    subject,
    references: [{ role: 'copies', target: { type: 'google.account', id: item.accountID } }],
    clear: { accountID: item.accountID, digest, version: item.version },
    payload: { googleID: item.googleID, facts: item.facts },
  });

  return subject.id;
}

// One that you forgot comes back as a new item.
async function readKeptID(
  tx: Pick<WriteTx<GoogleScope>, 'readSubjectState'>,
  type: ItemType,
  id: string,
): Promise<string | undefined> {
  const state = await tx.readSubjectState({ type, id });

  return state === 'present' ? id : undefined;
}
