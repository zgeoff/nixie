import type { WiredPort, WriteTx } from '@heynixie/kernel';
import { CODE_SUBJECT_TYPE, SESSION_SUBJECT_TYPE } from '../constants.ts';
import type { DeviceScope, SessionEnd, SessionRow } from '../types.ts';

export interface EndParts {
  readonly onSessionEnd: readonly WiredPort<[sessionID: string, how: SessionEnd], void>[];

  // Hears of each session once its end has committed.
  readonly onEnded: (sessionID: string) => void;
}

interface Ending {
  readonly sessionIDs: readonly string[];
  readonly how: SessionEnd;

  // The actor that ends them, or the service itself.
  readonly by: string;
}

// Ends each session that has not ended, with the unused codes made on it, and returns the sessions it
// ended. Signing one out also ends every session made from its codes, and from theirs.
export async function writeSessionEnds(
  tx: WriteTx<DeviceScope>,
  parts: EndParts,
  ending: Ending,
): Promise<readonly SessionRow[]> {
  const sessions =
    ending.how === 'signed-out'
      ? await readWithDescendants(tx, ending.sessionIDs)
      : await readSessions(tx, 'session_id', ending.sessionIDs);

  const ended: SessionRow[] = [];

  for (const session of sessions) {
    await writeCodeEnds(tx, session.session_id);

    if (session.revoked_at_ms !== null) {
      continue;
    }

    await tx.append({
      kind: 'devices.revoked',
      subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
      copies: [],
      payload: { revokedBy: ending.by, actionDigest: null, how: ending.how },
    });

    for (const onSessionEnd of parts.onSessionEnd) {
      await onSessionEnd(tx.wired, session.session_id, ending.how);
    }

    tx.afterCommit(() => {
      parts.onEnded(session.session_id);
    });

    ended.push(session);
  }

  return ended;
}

// Walks through a session that ended earlier too, because one that lapsed ended no other.
async function readWithDescendants(
  tx: WriteTx<DeviceScope>,
  sessionIDs: readonly string[],
): Promise<readonly SessionRow[]> {
  const found = new Map<string, SessionRow>();

  let next = await readSessions(tx, 'session_id', sessionIDs);

  while (next.length > 0) {
    for (const session of next) {
      found.set(session.session_id, session);
    }

    const made = await readSessions(
      tx,
      'issued_on',
      next.map((session) => session.session_id),
    );

    next = made.filter((session) => !found.has(session.session_id));
  }

  return [...found.values()];
}

function readSessions(
  tx: WriteTx<DeviceScope>,
  key: 'issued_on' | 'session_id',
  sessionIDs: readonly string[],
): Promise<readonly SessionRow[]> {
  return tx.db
    .selectFrom('devices_sessions')
    .selectAll()
    .where(key, 'in', sessionIDs)
    .orderBy('created_at_ms')
    .orderBy('session_id')
    .execute();
}

async function writeCodeEnds(tx: WriteTx<DeviceScope>, sessionID: string): Promise<void> {
  const codes = await tx.db
    .selectFrom('devices_codes')
    .select('code_id')
    .where('issued_on', '=', sessionID)
    .where('used_by', 'is', null)
    .where('ended_at_ms', 'is', null)
    .orderBy('code_id')
    .execute();

  for (const code of codes) {
    await tx.append({
      kind: 'devices.code-ended',
      subject: { type: CODE_SUBJECT_TYPE, id: code.code_id },
      copies: [],
      payload: {},
    });
  }
}
