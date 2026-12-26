import type { SentCopy } from '@heynixie/agent';

// null until the user first says, so the deployment's setting counts.
export type CopiesKept = 'always' | 'off' | { readonly untilMs: number } | null;

export interface CopyRow {
  request_id: string;

  // staged while its bytes are written, and dropped once they have to go.
  state: 'staged' | 'kept' | 'dropped';
  thread_id: string | null;
  bytes: number | null;

  // The event that holds the key, or null until the copy is kept.
  event_id: string | null;
  kept_at_ms: number | null;
}

// What a copy says of its request.
export type CopyFacts = Pick<SentCopy, 'requestID' | 'threadID' | 'sources'>;

export type CopyRead =
  | {
      readonly kind: 'read';
      readonly file: { readonly name: string; readonly mediaType: string };
      readonly bytes: Uint8Array<ArrayBuffer>;
    }
  | { readonly kind: 'missing' | 'damaged' };
