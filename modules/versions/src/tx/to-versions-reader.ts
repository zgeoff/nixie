import type { ReadTx } from '@heynixie/kernel';
import type { TableShape, VersionsScope } from '../types.ts';
import { toEventID } from './to-event-id.ts';
import type { VersionsReader } from './types.ts';

export function toVersionsReader<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(tx: ReadTx<VersionsScope<Owner, Type, Tables>>): VersionsReader {
  return {
    db: tx.db,
    readPayloads: (eventIDs) => tx.readPayloads(eventIDs.map((eventID) => toEventID(eventID))),
  };
}
