import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';
import { readService } from '../state/read-service.ts';
import { readSessionWords } from '../state/read-session-words.ts';
import type { CodingScope, SessionRow, StoredState } from '../types.ts';

// One session as the list of tasks shows it.
export interface SessionWork {
  readonly subject: { readonly type: string; readonly id: string };
  readonly name: string;
  readonly how: 'started' | 'joined';

  // let-go: nixie no longer follows it, and it may still run. unsure: nixie never learned whether it
  // started.
  readonly standing: 'open' | 'let-go' | 'ended' | 'unsure';

  // Null for a joined session or one that nixie let go.
  readonly state: string | null;
  readonly waitsForYou: boolean;
  readonly lastEventAtMs: number | null;
  readonly href: string;
}

// Each session that you haven't closed, or null while no service is connected, which leaves the whole
// region out.
export async function readWork(tx: ReadTx<CodingScope>): Promise<readonly SessionWork[] | null> {
  const service = await readService(tx);

  if (service === null) {
    return null;
  }

  // A start that failed left no session, and whoever asked for it knows.
  const rows = await tx.db
    .selectFrom('coding_sessions')
    .selectAll()
    .where('how', '<>', 'found')
    .where('state', '<>', 'failed')
    .where('is_closed', '=', 0)
    .orderBy('since_ms', 'desc')
    .orderBy('session_id')
    .execute();

  const words = await readSessionWords(tx, rows);

  return rows.map((row) => {
    const isJoined = row.how === 'joined';
    const standing = pickStanding(row);

    return {
      subject: { type: SESSION_SUBJECT_TYPE, id: row.session_id },
      name: words.get(row.session_id)?.name ?? '',
      how: isJoined ? 'joined' : 'started',
      standing,
      state: isJoined || standing === 'let-go' ? null : formatState(row.state),
      waitsForYou: !isJoined && row.state === 'waiting' && row.is_followed === 1,
      lastEventAtMs: row.last_event_at_ms,
      href: `/coding/${row.session_id}`,
    };
  });
}

// nixie doesn't follow a session yet while its start is out.
function pickStanding(row: Pick<SessionRow, 'state' | 'is_followed'>): SessionWork['standing'] {
  return match(row.state)
    .with('ended', 'failed', () => 'ended' as const)
    .with('starting', () => 'open' as const)
    .with('lost', () => 'unsure' as const)
    .with('running', 'waiting', 'idle', 'gone', () =>
      row.is_followed === 1 ? ('open' as const) : ('let-go' as const),
    )
    .exhaustive();
}

function formatState(state: StoredState): string {
  return match(state)
    .with('starting', () => 'Starting')
    .with('running', () => 'Running')
    .with('waiting', () => 'Waiting for you')
    .with('idle', () => 'Idle')
    .with('ended', 'failed', () => 'Ended')
    .with('gone', 'lost', () => 'Out of reach')
    .exhaustive();
}
