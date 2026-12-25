import type { ReadTx } from '@heynixie/kernel';
import { toContacts } from '../connection/to-contacts.ts';
import { CHANGES_CODING, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { readService } from '../state/read-service.ts';
import type { CodingScope } from '../types.ts';

// A steer and a message use the session, so a pause of the session holds them.
export async function readInputImpact(tx: ReadTx<CodingScope>, codingID: string) {
  const service = await readService(tx);

  return {
    ...CHANGES_CODING,
    contacts: toContacts(service),
    destinations: [{ kind: 'coding-session', id: codingID }],
    uses: [{ type: SESSION_SUBJECT_TYPE, id: codingID }],
    price: 0,
  };
}
