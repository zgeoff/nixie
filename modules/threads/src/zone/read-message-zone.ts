import type { ReadTx } from '@heynixie/kernel';
import { readMessagePayload } from '../messages/read-message-payload.ts';
import type { AnyMessageType, ThreadsScope } from '../types.ts';
import { isTimeZone } from './is-time-zone.ts';
import { parseMessageZone } from './parse-message-zone.ts';

const PAGE_SIZE = 64;

// Reads the latest user zone from inline messages and from the authorized sources of references.
export async function readMessageZone(
  tx: ReadTx<ThreadsScope>,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<string | null> {
  const inline = await readInlineZone(tx);

  const referencedTypes = [...types].flatMap(([name, type]) =>
    type.readValue === undefined ? [] : [name],
  );

  if (referencedTypes.length === 0) {
    return inline?.zone ?? null;
  }

  let beforeSeq = Number.MAX_SAFE_INTEGER;

  for (;;) {
    const rows = await tx.db
      .selectFrom('threads_messages')
      .select(['event_id', 'from_kind', 'type', 'thread_id', 'seq'])
      .where('from_kind', '=', 'user')
      .where('type', 'in', referencedTypes)
      .where('is_forgotten', '=', 0)
      .where('seq', '>', inline?.seq ?? 0)
      .where('seq', '<', beforeSeq)
      .orderBy('seq', 'desc')
      .limit(PAGE_SIZE)
      .execute();

    const last = rows.at(-1);

    if (last === undefined) {
      return inline?.zone ?? null;
    }

    const opened = await tx.readPayloads(rows.map((row) => row.event_id));

    for (const row of rows) {
      const said = await readMessagePayload(tx.wired, row, opened.get(row.event_id), types);

      const zone = parseMessageZone(said);

      if (zone !== null && isTimeZone(zone)) {
        return zone;
      }
    }

    beforeSeq = last.seq;
  }
}

async function readInlineZone(tx: ReadTx<ThreadsScope>) {
  const unknown: string[] = [];

  for (;;) {
    const newest = await tx.db
      .selectFrom('threads_zones')
      .select(['zone', 'seq'])
      .where('zone', 'not in', unknown)
      .orderBy('seq', 'desc')
      .limit(1)
      .executeTakeFirst();

    if (newest === undefined || isTimeZone(newest.zone)) {
      return newest;
    }

    unknown.push(newest.zone);
  }
}
