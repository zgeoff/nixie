import type { CheckedTables } from '@heynixie/db/migration';

// `ring` says that nixie is calling, and only a ring sends it
export type NoticeSentence = 'items' | 'nothing' | 'stop' | 'ring' | 'private';

export type NoticeLevel = 'quiet' | 'loud';

// What the notifier hands the sender. No field comes from a model, a task or a record's payload,
// so a notice never holds a person, an action, an amount or a time.
export interface PushNotice {
  // a loud notice alerts, and a quiet one replaces the notice on screen without a sound
  readonly level: NoticeLevel;

  // the items that wait, 0 or more
  readonly count: number;
  readonly sentence: NoticeSentence;

  // the client's digest
  readonly link: string;

  // how long a push service keeps the notice for an offline browser; the sender's own default when
  // absent. A ring sets the time it has left, so a late device never shows a ring that is over.
  readonly timeToLiveSeconds?: number;
}

// One browser's subscription, as its push service gave it.
export interface PushTarget {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

// A stored subscription. Each write of its endpoint gives the row a new generation, so a removal
// that names a generation never takes away a row that a later write replaced.
export interface StoredPushTarget extends PushTarget {
  readonly isPrivate?: boolean;
  readonly generation: string;
}

export type PushResult =
  | { readonly status: 'sent' }

  // the push service answered 404 or 410, so the subscription no longer exists
  | { readonly status: 'gone' }

  // a 429, a 5xx or no answer; the push service may name a wait
  | { readonly status: 'retry'; readonly afterMs: number }
  | { readonly status: 'failed' };

// The port that the web push adapter implements.
export interface PushSender {
  readonly send: (target: PushTarget, notice: PushNotice) => Promise<PushResult>;
}

// mapped types, because Kysely's table map needs the index signature an interface lacks
export type ChannelTables = CheckedTables<
  Readonly<{
    client_locks: {
      readonly identity_id: string;
      readonly idle_ms: number | null;
      readonly is_manual: number;
      readonly idle_until_ms: number | null;
      readonly generation: number;
    };
    push_subscriptions: {
      readonly endpoint: string;
      readonly identity_id: string;
      readonly p256dh: string;
      readonly auth: string;
      readonly generation: string;
      readonly created_at: number;
    };
  }>
>;
