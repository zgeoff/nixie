import type { SessionState } from '../types.ts';

// How a session is now, as the service said.
export interface LiveState {
  readonly state: SessionState;
  readonly question: string | null;
  readonly lastReply: string | null;
  readonly atMs: number;
}
