import { parseStored } from '@heynixie/events';
import { ACTION_RULED, ACTION_RULED_CLEAR } from '../../act/constants.ts';
import { readSubjectEvents } from '../../act/read-subject-events.ts';
import type { KernelReadTx } from '../../kernel-parts.ts';
import { parseStoredContacts } from '../../places/parse-stored-contacts.ts';
import type { ContactPlace } from '../../types.ts';
import { collectKeptPlaces } from '../decide/collect-kept-places.ts';
import type { PlaceRecord } from '../decide/collect-kept-places.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readApprovedContacts } from './read-approved-contacts.ts';

// The places a probe of the send may look at: those its attempts were allowed. An older nixie kept
// none, so a probe of its send looks at none.
export async function readKeptPlaces(
  ktx: KernelReadTx,
  deps: SendsDeps,
  row: SendRow,
): Promise<readonly ContactPlace[]> {
  const records = await readPlaceRecords(ktx, deps, row);

  return collectKeptPlaces(records, row.is_restored === 1);
}

async function readPlaceRecords(
  ktx: KernelReadTx,
  deps: SendsDeps,
  row: SendRow,
): Promise<readonly PlaceRecord[]> {
  const log = deps.context.log;

  const approved = await readApprovedContacts(ktx, deps, row);
  const acted = await readSubjectEvents(log, ktx.tx, { type: 'kernel.action', id: row.action_id });
  const sent = await readSubjectEvents(log, ktx.tx, { type: 'kernel.send', id: row.send_id });

  const events = [...acted, ...sent].toSorted((left, right) => left.seq - right.seq);
  const records: PlaceRecord[] = [];

  for (const event of events) {
    if (event.kind === 'kernel.send-attempt-started') {
      records.push({ kind: 'started' });
    }

    if (event.kind === 'kernel.send-held') {
      records.push({ kind: 'held' });
    }

    // Only the last answer matters, so each stands for the card that was approved last.
    if (event.kind === 'kernel.send-answered') {
      records.push({ kind: 'approved', contacts: approved });
    }

    if (event.kind === ACTION_RULED) {
      const clear = parseStored(event.kind, ACTION_RULED_CLEAR, event.clear);

      const read = await log.readPayload(ktx.tx, event.eventID);

      records.push({
        kind: 'ruled',
        isAllowed: clear.ruling === 'allow',
        isFound: read.kind === 'present' && read.payload['destination'] !== undefined,
        contacts: parseStoredContacts(read),
      });
    }
  }

  return records;
}
