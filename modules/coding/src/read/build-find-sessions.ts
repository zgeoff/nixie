import { done, field } from '@heynixie/kernel';
import type { Operation, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { pickTries } from '../call/pick-tries.ts';
import { runServiceCall } from '../call/run-service-call.ts';
import { probeIsConnected } from '../connection/probe-is-connected.ts';
import { toContacts } from '../connection/to-contacts.ts';
import { CODING_KINDS, READS_CODING, SEND_WAIT_MS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { readService } from '../state/read-service.ts';
import { readSessionWords } from '../state/read-session-words.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingParts, CodingScope, ReachableSession, SessionRow } from '../types.ts';

const foundSession = z.object({
  codingID: field.id(SESSION_SUBJECT_TYPE),
  name: field.outsideText(),
  target: z.string(),
  folder: field.outsideText(),
  state: z.enum(['running', 'waiting', 'idle', 'gone']),
  isFollowed: z.boolean(),

  // The thread that started or joined it, or null when none did.
  followedBy: z.string().nullable(),
});

const findOutput = z.object({ sessions: z.array(foundSession) });

type FindOutput = z.output<typeof findOutput>;

const nothing = z.object({});

const DESCRIPTION = [
  'Lists the coding sessions that have not ended on your machines, those that nixie did not start too.',
  'Use it to find a session to join, by passing its codingID as session to coding_start.',
  'A machine that does not answer is left out.',
].join(' ');

// Asks the service. Each session keeps the ID that it first got here.
export function buildFindSessions(
  parts: CodingParts,
): Operation<
  CodingScope,
  Record<string, never>,
  FindOutput,
  { kind: 'no-service' },
  undefined,
  Record<string, never>,
  readonly ReachableSession[]
> {
  return {
    description: DESCRIPTION,
    input: z.strictObject({}),
    output: findOutput,
    refusal: z.object({ kind: z.literal('no-service') }),
    describeRefusal: () => 'No coding service is connected.',
    recordsUse: [CODING_KINDS.found],
    isOffered: probeIsConnected,
    check: async (_input, tx) => {
      const service = await readService(tx);

      return service === null ? { kind: 'refused', refusal: { kind: 'no-service' } } : undefined;
    },
    impact: async (_input, tx) => {
      const service = await readService(tx);

      return {
        ...READS_CODING,
        contacts: toContacts(service),
      };
    },
    describe: () => ({ sentence: 'Look for coding sessions', fields: [] }),
    apply: (tx) => tx.send({}),
    send: {
      intent: nothing.strict(),
      retry: { kind: 'repeatable' },
      whenUnknown: 'fail',
      waitMs: SEND_WAIT_MS,
      tries: pickTries,
      attempt: async (_intent, context) => {
        const listed = await runServiceCall(context, parts, async (called) => {
          const reply = await called.service.list(called.line, called.connected.targets);

          return reply.kind === 'ok'
            ? {
                kind: 'ok',
                value: reply.value.filter((session) =>
                  called.connected.targets.includes(session.target),
                ),
              }
            : reply;
        });

        return listed.kind === 'missing' ? [] : listed.value;
      },
      record: async (tx, _intent, outcome) =>
        outcome.kind === 'done' && outcome.sent !== null
          ? done({ sessions: await writeFoundSessions(tx, outcome.sent) })
          : undefined,
    },
  };
}

async function writeFoundSessions(
  tx: WriteTx<CodingScope>,
  listed: readonly ReachableSession[],
): Promise<FindOutput['sessions']> {
  const sessions: FindOutput['sessions'] = [];

  for (const found of listed) {
    if (found.state !== 'ended') {
      const row = await writeFound(tx, found);

      sessions.push({
        codingID: toCodingID(row.sessionID),
        name: found.name,
        target: found.target,
        folder: found.folder,
        state: found.state,
        isFollowed: row.isFollowed,
        followedBy: row.isFollowed ? row.threadID : null,
      });
    }
  }

  return sessions;
}

interface FoundRow {
  readonly sessionID: string;
  readonly isFollowed: boolean;
  readonly threadID: string | null;
}

// The record nixie has of the session, which a new one gets here.
async function writeFound(tx: WriteTx<CodingScope>, found: ReachableSession): Promise<FoundRow> {
  const rows = await tx.db
    .selectFrom('coding_sessions')
    .selectAll()
    .where('external_id', '=', found.sessionID)
    .orderBy('is_followed', 'desc')
    .orderBy('since_ms', 'desc')
    .execute();

  const [row] = rows;

  if (row === undefined || isOutdated(row, found)) {
    const sessionID = row?.session_id ?? tx.newSubject(SESSION_SUBJECT_TYPE).id;

    await writeCodingEvent(tx, {
      kind: CODING_KINDS.found,
      sessionID,
      clear: { externalID: found.sessionID, target: found.target, state: found.state },
      payload: { name: found.name },
    });

    return { sessionID, isFollowed: false, threadID: null };
  }

  // The list repeats the session's name, so a forget of the session erases this result too. nixie knows
  // that a result holds a session's words once the call opens them.
  await readSessionWords(tx, [row]);

  return {
    sessionID: row.session_id,
    isFollowed: row.is_followed === 1,
    threadID: row.thread_id,
  };
}

// The card for joining shows the state, so one that nixie only found is kept as it was last seen. One
// that ended can run again in the service.
function isOutdated(row: SessionRow, found: ReachableSession): boolean {
  const isKept = row.is_followed === 1 || (row.how !== 'found' && row.state !== 'ended');

  return !isKept && (row.state !== found.state || row.target !== found.target);
}
