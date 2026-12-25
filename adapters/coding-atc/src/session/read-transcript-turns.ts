import type { ATCFleet } from '../call/connect-atc.ts';
import { runATCCall } from '../call/run-atc-call.ts';
import type { Reply, SessionTurn } from '../types.ts';
import { collectTranscriptTurns } from './collect-transcript-turns.ts';
import type { TranscriptRow } from './collect-transcript-turns.ts';

const PAGE_ROWS = 200;

// The newest turns of a session's transcript, which the gateway pages oldest first, or null for an
// agent that keeps no transcript to read.
export async function readTranscriptTurns(
  atc: ATCFleet,
  sessionID: string,
  count: number,
): Promise<Reply<readonly SessionTurn[] | null>> {
  if (count === 0) {
    return { kind: 'ok', value: [] };
  }

  let rows: readonly TranscriptRow[] = [];
  let cursor: string | null = null;

  for (;;) {
    const from: { readonly cursor?: string } = cursor === null ? {} : { cursor };

    const page = await runATCCall(
      () => atc.session.read({ session: sessionID, limit: PAGE_ROWS, ...from }),
      { procedure: 'session.read', isKeyed: false },
    );

    if (page.kind === 'refused' && page.reason === 'unsupported') {
      return { kind: 'ok', value: null };
    }

    if (page.kind !== 'ok') {
      return page;
    }

    rows = pickNewestRows([...rows, ...page.value.rows], count);

    if (!page.value.more) {
      return { kind: 'ok', value: collectTranscriptTurns(rows, count) };
    }

    cursor = page.value.cursor;
  }
}

// The rows of the newest turns alone, so a long transcript is never held whole. A user row begins a
// turn.
function pickNewestRows(rows: readonly TranscriptRow[], count: number): readonly TranscriptRow[] {
  const starts = rows.flatMap((row, index) => (row.role === 'user' ? [index] : []));

  return rows.slice(starts.at(-count) ?? 0);
}
