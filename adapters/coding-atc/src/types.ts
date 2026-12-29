import type { FeatureNetwork, SealedSecret } from '@heynixie/kernel';
import type { ATCFleet } from './call/connect-atc.ts';

// The network, the key and the end of one piece of work.
export interface ServiceLine {
  readonly url: string;
  readonly network: Pick<FeatureNetwork, 'fetch'>;
  readonly key: SealedSecret;
  readonly signal: AbortSignal;
}

// missing: atc has no such session, or no longer has it.
export type Failure =
  | { readonly kind: 'missing' }
  | { readonly kind: 'key-refused'; readonly reason: string }

  // atc did nothing. canClear: the same call may work later.
  | { readonly kind: 'refused'; readonly reason: string; readonly canClear: boolean }

  // The call may have reached a session.
  | { readonly kind: 'unknown'; readonly reason: string };

export type Reply<Value> = { readonly kind: 'ok'; readonly value: Value } | Failure;

// gone: out of reach.
export type SessionState = 'running' | 'waiting' | 'idle' | 'ended' | 'gone';

export interface SessionTurn {
  readonly user: string;
  readonly assistant: string;
  readonly tools: readonly string[];
}

export type NoteLabel = 'progress' | 'blocked' | 'decision';

export type SessionEvent = {
  readonly key: string;
  readonly sessionID: string;
  readonly atMs: number;
} & (
  | { readonly kind: 'note'; readonly label: NoteLabel; readonly text: string }
  | { readonly kind: 'answered'; readonly messageRef: string; readonly text: string }
  | { readonly kind: 'unanswered'; readonly messageRef: string; readonly text: string }
  | { readonly kind: 'touched' }
);

// A session as the gateway lists it.
export type SessionEntry = Awaited<ReturnType<ATCFleet['session']['list']>>['sessions'][number];

export type GatewayMenu = NonNullable<Awaited<ReturnType<ATCFleet['session']['menu']>>['menu']>;

// An event of the gateway's trail.
export type TrailEvent = Awaited<ReturnType<ATCFleet['events']['read']>>['events'][number];
