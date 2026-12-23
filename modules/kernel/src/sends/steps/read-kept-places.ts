import { parseStored } from '@heynixie/events';
import { toTagged } from '@zgeoff/std';
import { ACTION_RULED, ACTION_RULED_CLEAR } from '../../act/constants.ts';
import { readSubjectEvents } from '../../act/read-subject-events.ts';
import type { KernelReadTx } from '../../kernel-parts.ts';
import { parseImpactPlaces } from '../../places/parse-impact-places.ts';
import { parseStoredContacts } from '../../places/parse-stored-contacts.ts';
import type { ActionID, ContactPlace } from '../../types.ts';
import { collectKeptPlaces } from '../decide/collect-kept-places.ts';
import type { PlaceRecord } from '../decide/collect-kept-places.ts';
import type { SendRow, SendsDeps } from '../types.ts';

// The places a probe of the send may look at: those its attempts were allowed. For a send whose
// rulings kept none, as an older nixie wrote them, the sites that its card named.
export async function readKeptPlaces(
  ktx: KernelReadTx,
  deps: SendsDeps,
  row: SendRow,
): Promise<readonly ContactPlace[]> {
  const records = await readPlaceRecords(ktx, deps, row);

  const kept = collectKeptPlaces(records, row.is_restored === 1);

  return kept ?? readCardPlaces(ktx, deps, toTagged<ActionID>(row.action_id));
}

async function readPlaceRecords(
  ktx: KernelReadTx,
  deps: SendsDeps,
  row: SendRow,
): Promise<readonly PlaceRecord[]> {
  const log = deps.context.log;

  const acted = await readSubjectEvents(log, ktx.tx, { type: 'kernel.action', id: row.action_id });
  const sent = await readSubjectEvents(log, ktx.tx, { type: 'kernel.send', id: row.send_id });

  const events = [...acted, ...sent].toSorted((left, right) => left.seq - right.seq);
  const records: PlaceRecord[] = [];

  for (const event of events) {
    if (event.kind === 'kernel.send-attempt-started') {
      records.push({ kind: 'started' });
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

async function readCardPlaces(
  ktx: KernelReadTx,
  deps: SendsDeps,
  actionID: ActionID,
): Promise<readonly ContactPlace[]> {
  const actions = deps.parts().actions;

  const places = await actions.readPlaces(ktx, actionID);
  const words = await actions.readKeptWords(ktx, actionID);

  const named = (places?.destinations ?? []).filter(
    (place) => place.kind === 'host' && words !== null && isNamed(place.id, words),
  );

  const parsed = parseImpactPlaces({ destinations: named });

  return parsed.kind === 'invalid' || parsed.contacts === 'any' ? [] : parsed.contacts;
}

// A host inside a longer one, such as shop.example in www.shop.example, is not the one named.
function isNamed(host: string, words: string): boolean {
  return new RegExp(`(?<![\\w.-])${RegExp.escape(host)}(?!\\.?[\\w-])`, 'iu').test(words);
}
