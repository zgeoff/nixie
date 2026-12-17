import type { Ref } from '@heynixie/core';
import type { CallOutcome, FailureKind, Stop, TurnOutcome } from '../types.ts';

export type RequestPurpose = 'turn' | 'compaction';

export type RenewalReason = 'forget' | 'import';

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
        readonly wake: false;
        readonly messageID: string;
        readonly source: Ref;
      }
    | { readonly kind: 'input'; readonly turnID: string; readonly wake: true; readonly key: string }
    | { readonly kind: 'wake'; readonly key: string }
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

        // The tool marked the call's words as the assistant's alone.
        readonly isPrivate: boolean;

        // The call finished, but its tool names no subject its words came from.
        readonly isUntraced: boolean;

        // The call ended the turn, as the silent end does.
        readonly endsTurn: boolean;
      }
    | {
        readonly kind: 'request-ended';
        readonly turnID: string;
        readonly requestID: string;
        readonly purpose: RequestPurpose;
        readonly outcome: 'failed' | 'interrupted';
        readonly error: FailureKind | null;
      }
    | {
        readonly kind: 'turn-ended';
        readonly turnID: string;
        readonly outcome: TurnOutcome;
        readonly silent: boolean;

        // The turn leaves the model's transcript: it only woke, and ended silently with no word.
        readonly omitted: boolean;
      }
    | {
        readonly kind: 'compacted';
        readonly turnID: string | null;
        readonly requestID: string | null;
        readonly covers: readonly Ref[];

        // true when the summarised transcript held a call no link ties to what it made or read: a
        // held or cut-off call, or one whose tool names no source.
        readonly unlinked: boolean;
      }
    | { readonly kind: 'interrupt'; readonly turnID: string }

    // What became of a held call, which opens a turn like a message.
    | {
        readonly kind: 'settled';
        readonly turnID: string;
        readonly callID: string;
        readonly holdID: string;
      }

    // The transcript before forgetSeq is erased, and the next request renews it.
    | {
        readonly kind: 'cleared';
        readonly reason: RenewalReason;
        readonly forgetSeq: number | null;
        readonly untracedSummaries: number;
      }

    // Opens a transcript with the thread's recent messages, read after afterMessageID.
    | {
        readonly kind: 'renewed';
        readonly reason: RenewalReason;
        readonly afterMessageID: string | null;
        readonly sources: readonly Ref[];

        // Summaries the clears before it dropped because they held a call with no link.
        readonly untracedSummaries: number;
      }
  );
