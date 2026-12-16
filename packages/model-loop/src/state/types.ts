import type { Ref } from '@heynixie/core';
import type { CallOutcome, FailureKind, Stop, TurnOutcome } from '../types.ts';

export type RequestPurpose = 'turn' | 'compaction';

export interface CallRef {
  readonly id: string;
  readonly name: string;
}

interface RecordBase {
  readonly seq: number;
  readonly eventID: string;
  readonly atMs: number;
  readonly erased: boolean;
}

// One transcript record as its row tells it, with no words.
export type LoopRecord = RecordBase &
  (
    | {
        readonly kind: 'input';
        readonly turnID: string;
        readonly messageID: string;
        readonly source: Ref;
      }
    | { readonly kind: 'cursor'; readonly messageID: string }
    | { readonly kind: 'context'; readonly turnID: string; readonly sources: readonly Ref[] }
    | {
        readonly kind: 'request-started';
        readonly turnID: string;
        readonly requestID: string;
        readonly purpose: RequestPurpose;
      }
    | {
        readonly kind: 'message';
        readonly turnID: string;
        readonly requestID: string;
        readonly stop: Stop;
        readonly calls: readonly CallRef[];
        readonly contextTokens: number | null;

        // The delivered reply, which the answer copies, or null when the answer had no text.
        readonly reply: Ref | null;
      }
    | { readonly kind: 'call-input'; readonly turnID: string; readonly callID: string }
    | {
        readonly kind: 'call-started';
        readonly turnID: string;
        readonly callID: string;
        readonly operation: string;
      }
    | {
        readonly kind: 'call-ended';
        readonly turnID: string;
        readonly callID: string;
        readonly outcome: CallOutcome;
        readonly sources: readonly Ref[];

        // The hold core made when the outcome is held.
        readonly holdID: string | null;
      }
    | {
        readonly kind: 'request-ended';
        readonly turnID: string;
        readonly requestID: string;
        readonly purpose: RequestPurpose;
        readonly outcome: 'failed' | 'interrupted';
        readonly error: FailureKind | null;
      }
    | { readonly kind: 'turn-ended'; readonly turnID: string; readonly outcome: TurnOutcome }
    | {
        readonly kind: 'compacted';
        readonly turnID: string | null;
        readonly requestID: string | null;
        readonly covers: readonly Ref[];
      }
    | { readonly kind: 'interrupt'; readonly turnID: string }

    // What became of a held call, which opens a turn like a message.
    | {
        readonly kind: 'settled';
        readonly turnID: string;
        readonly callID: string;
        readonly holdID: string;
      }
  );
