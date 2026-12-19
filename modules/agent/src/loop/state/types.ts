import type { SubjectRef } from '@heynixie/kernel';
import type { FailureKind, Stop, TurnOutcome } from '../../types.ts';
import type { CallOutcome } from '../types.ts';

export type RequestPurpose = 'turn' | 'compaction';

// age: the transcript is older than nixie keeps what its tools returned.
export type RenewalReason = 'forget' | 'import' | 'age';

export interface CallRef {
  readonly id: string;
  readonly name: string;
}

// The loop's one table. Each row is a projection of one loop event and holds no words.
export interface LoopTables {
  readonly agent_records: {
    event_id: string;
    seq: number;
    at_ms: number;
    thread_id: string;
    kind: string;
    clear_json: string;
    erased: number;
  };

  readonly agent_copies: {
    copy_id: string;
    event_id: string;
    thread_id: string;
    turn_id: string;
    request_id: string;
    file_id: string;
    bytes: number;
    at_ms: number;
  };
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
        readonly source: SubjectRef;

        // When the thread received the message, which its stamp shows.
        readonly sentAtMs: number;

        // The short ID the model reads for the message, and v1's type for a delivered one.
        readonly shortID?: string;
        readonly messageType?: string;

        // What the turn acts for, such as a task's run.
        readonly scopeID?: string;

        // The marks of what the message showed the model, left out when it showed none.
        readonly marks?: readonly string[];

        // The files it names, by ID, left out when it names none.
        readonly fileIDs?: readonly string[];
      }
    | {
        readonly kind: 'input';
        readonly turnID: string;
        readonly wake: true;
        readonly key: string;
        readonly scopeID?: string;
      }
    | { readonly kind: 'wake'; readonly key: string }
    | { readonly kind: 'cursor'; readonly messageID: string }
    | {
        readonly kind: 'context';
        readonly turnID: string;
        readonly sources: readonly SubjectRef[];
        readonly marks: readonly string[];
      }
    | { readonly kind: 'heads-up'; readonly turnID: string }
    | {
        readonly kind: 'request-started';
        readonly turnID: string;
        readonly requestID: string;
        readonly purpose: RequestPurpose;

        // The message that cut the retry's wait short before this request, so it cuts no other.
        readonly cutBy?: string;
      }
    | {
        readonly kind: 'message';
        readonly turnID: string;
        readonly requestID: string;
        readonly stop: Stop;
        readonly calls: readonly CallRef[];
        readonly contextTokens: number | null;

        // The delivered reply, which the answer copies, or null when the answer had no text.
        readonly reply: SubjectRef | null;
      }
    | { readonly kind: 'call-input'; readonly turnID: string; readonly callID: string }
    | {
        readonly kind: 'call-started';
        readonly turnID: string;
        readonly callID: string;
        readonly name: string;
      }
    | {
        readonly kind: 'call-ended';
        readonly turnID: string;
        readonly callID: string;
        readonly outcome: CallOutcome;
        readonly sources: readonly SubjectRef[];

        // The items the result delivered, as namespace:id@version, while it stays in context.
        readonly marks: readonly string[];

        // The surface marked the call's words as the assistant's alone.
        readonly isPrivate: boolean;

        // The call finished, but nixie could not see what its words came from.
        readonly isUntraced: boolean;

        // The call ended the turn, as the silent end does.
        readonly endsTurn: boolean;

        // A stopped call that the host stopped before any of it ran, so it may run again.
        readonly isUnstarted: boolean;

        // The pictures it shows, by file ID, left out when it shows none.
        readonly fileIDs?: readonly string[];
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
      }
    | { readonly kind: 'interrupt'; readonly turnID: string }

    // The thread's verdict on a request's end said its limit is reached.
    | { readonly kind: 'limited'; readonly turnID: string; readonly requestID: string }

    // Asks for a renewal without a forget, such as after an import. fresh asks for none of what came
    // before: the next turn opens a transcript of its own.
    | { readonly kind: 'cleared'; readonly reason: RenewalReason | 'fresh' }

    // Opens a transcript with the thread's recent messages, read after afterMessageID.
    | {
        readonly kind: 'renewed';
        readonly reason: RenewalReason;
        readonly afterMessageID: string | null;
        readonly sources: readonly SubjectRef[];
      }
  );
