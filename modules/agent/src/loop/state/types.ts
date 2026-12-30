import type { SubjectRef } from '@heynixie/kernel';
import type {
  ContextQuery,
  FailureKind,
  FileRef,
  ModelChoice,
  Stop,
  TurnOutcome,
} from '../../types.ts';
import type { ToolUseOutcome } from '../types.ts';

export type RequestPurpose = 'turn' | 'compaction';

// Older transcripts also record requests interrupted when the user forgot a source.
export type RequestCut = 'restart' | 'forget' | 'user';

// Why a transcript opened.
export type OpeningReason = NonNullable<ContextQuery['opening']>;

export type RenewalReason = Exclude<OpeningReason, 'first' | 'fresh' | 'compaction'>;

// fresh starts a transcript that holds nothing of the one before, where the rest rebuild it.
export type ClearReason = RenewalReason | 'fresh';

export type CompactionCause = 'threshold';

export interface ToolUseRef {
  readonly id: string;
  readonly name: string;
}

// Why no request shows a picture that a record names.
export type UnshownReason = 'missing' | 'damaged' | 'unreadable' | 'too-big';

// A file as the record that names it keeps it, with no name, since a name is the file's own words.
export interface KeptFile extends FileRef {
  // Left out for a file that couldn't be read.
  readonly mediaType?: string;

  // The size of the copy that a request carries, for a picture, and of the file for any other.
  readonly bytes?: number;
  readonly durationMs?: number;

  // Set once for a picture that no request can show, so each request leaves out the same ones.
  readonly unshown?: UnshownReason;
}

// The files a record brought: those that came with a message, and the pictures that a feature or a
// tool showed. Each is left out when there is none.
export interface KeptFiles {
  readonly files?: readonly KeptFile[];
  readonly pictures?: readonly KeptFile[];
}

// An ask that is out now.
export interface AskRow {
  request_id: string;
  feature: string;
  role: string;
  provider: string;
  model: string;
  started_at_ms: number;
  started_seq: number;
}

// Each row is a projection of the agent's events and holds no words.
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
  readonly agent_asks: AskRow;
}

export interface RecordBase {
  readonly seq: number;
  readonly eventID: string;
  readonly atMs: number;
  readonly erased: boolean;
}

// Of a record whose time a request shows.
interface ShownTime {
  // The zone the record was written in, which every request shows its times in.
  readonly zone: string;
}

// What a request was built from, in IDs and places alone, so it can be shown again later.
export interface RequestSelection {
  readonly openingID: string;

  // The newest record it was built from.
  readonly seenSeq: number;

  // The oldest message from before a summary that it kept, or null when it kept none.
  readonly recentFromSeq: number | null;

  // The places of the pictures it carried.
  readonly pictures: readonly string[];

  readonly liveResults?: readonly string[];

  // What it showed of the files that its records name, or null when it read none. Left out of a request
  // recorded before nixie kept this.
  readonly files?: FileSelection | null;

  // The version of nixie that built it.
  readonly version: string;
}

// What a request showed of its files, without their names, since a name is the file's own words.
export interface FileSelection {
  // false for a model that sees no picture at all.
  readonly seesPictures: boolean;
  readonly facts: readonly {
    readonly fileID: string;
    readonly shortID: string | null;

    // Why the file could not be read then, or null for one that could.
    readonly gone: Exclude<UnshownReason, 'too-big'> | null;
  }[];

  // The places of the pictures that it had room for and could not show.
  readonly unshown: readonly { readonly place: string; readonly reason: UnshownReason }[];

  // Where it said that nixie had left older pictures out.
  readonly notices: readonly {
    // The request that the notice stands before, or null for the one that records this.
    readonly requestID: string | null;

    // The record that the notice takes its ID and time from.
    readonly anchorID: string;
    readonly leftOut: number;
    readonly oversized: 'message' | 'result' | null;
  }[];
}

// One transcript record as its row tells it, with no words.
export type LoopRecord = RecordBase &
  (
    | ({
        readonly kind: 'input';
        readonly turnID: string;
        readonly wake: false;
        readonly audienceMembershipIDs?: readonly string[];
        readonly audienceAgentIDs?: readonly string[];
        readonly membershipVersion?: number;
        readonly messageID: string;
        readonly source: SubjectRef;

        // When the thread received the message, which its stamp shows.
        readonly sentAtMs: number;

        // The short ID the model reads for the message, and the type of a delivered one.
        readonly shortID?: string;
        readonly messageType?: string;

        // The gaps before the turn that this message starts.
        readonly sinceTurnMs?: number;
        readonly sinceOwnerMs?: number;

        // What the turn acts for, such as a task's run.
        readonly scopeID?: string;

        // The items the message showed the model, left out when it showed none.
        readonly shownItems?: readonly string[];

        // When it was due to wake the thread, left out for the user's own and for one that wakes nothing.
        readonly wokeAtMs?: number;

        // The last message that its request takes, as nothing joins a task's brief.
        readonly endsBatch?: true;
      } & ShownTime &
        KeptFiles)
    | {
        readonly kind: 'input';
        readonly turnID: string;
        readonly wake: true;
        readonly audienceMembershipIDs?: readonly string[];
        readonly audienceAgentIDs?: readonly string[];
        readonly membershipVersion?: number;
        readonly key: string;
        readonly scopeID?: string;
      }
    | { readonly kind: 'wake'; readonly key: string }
    | { readonly kind: 'cursor'; readonly messageID: string }
    | ({
        readonly kind: 'context';
        readonly sourceRefs?: readonly SubjectRef[];
        readonly turnID: string;
        readonly shownItems: readonly string[];

        // The request whose answer's tools changed something, for what the sources gave after them. Left
        // out for the context of the turn's messages.
        readonly afterRequestID?: string;
      } & ShownTime)

    // The prompt, the tools and the status lines that every request of the transcript sends. It names no
    // turn, since a quiet wake may open a transcript and its turn's records leave the requests.
    | ({
        readonly kind: 'opened';
        readonly sourceRefs?: readonly SubjectRef[];
        readonly reason: OpeningReason;

        // A keyed digest of the prompt and the tools.
        readonly digest: string;

        // The name of the model it opened on.
        readonly model: string;

        // The ID of the model's provider.
        readonly provider: string;

        // The names of the tools it carried in from the transcript before.
        readonly carried: readonly string[];
      } & ShownTime)
    | ({ readonly kind: 'heads-up'; readonly turnID: string } & ShownTime)
    | {
        readonly kind: 'request-started';
        readonly turnID: string;
        readonly requestID: string;
        readonly purpose: RequestPurpose;

        // The message that cut the retry's wait short before this request, so it cuts no other.
        readonly cutBy?: string;

        // It had no room for a message that waited as it went out.
        readonly isFull?: true;

        // The context window of the model it went to.
        readonly contextWindow: number;

        // What the user chose for it.
        readonly choice: ModelChoice;

        // What it was built from. Left out of a request recorded before nixie kept this.
        readonly selection?: RequestSelection;
      }
    | {
        readonly kind: 'message';
        readonly turnID: string;
        readonly requestID: string;
        readonly stop: Stop;
        readonly toolUses: readonly ToolUseRef[];
        readonly contextTokens: number | null;

        // The delivered reply, which the answer copies, or null when the answer had no text.
        readonly reply: SubjectRef | null;
      }
    | { readonly kind: 'tool-use-input'; readonly turnID: string; readonly toolUseID: string }
    | {
        readonly kind: 'tool-use-started';
        readonly turnID: string;
        readonly toolUseID: string;
        readonly name: string;
      }
    | {
        readonly kind: 'tool-use-ended';
        readonly turnID: string;
        readonly toolUseID: string;
        readonly outcome: ToolUseOutcome;

        // The items the result delivered, as namespace:id@version, while it stays in context.
        readonly shownItems: readonly string[];

        // The names of the tools it loaded, which outlive their forms.
        readonly loads: readonly string[];

        // The tool use ended the turn, as the silent end does.
        readonly endsTurn: boolean;

        // The short ID of the question that the user was asked first, left out when none was.
        readonly questionShortID?: string;

        // The record holds what the action changed.
        readonly hasChanged: boolean;

        // The action the tool use ran, left out when it ran none.
        readonly actionID?: string;

        // The pictures the result showed.
        readonly pictures?: readonly KeptFile[];
      }
    | {
        readonly kind: 'request-ended';
        readonly stop?: Stop;
        readonly turnID: string;
        readonly requestID: string;
        readonly purpose: RequestPurpose;
        readonly outcome: 'failed' | 'interrupted';
        readonly error: FailureKind | null;

        // Left out for a request that failed, and by a version that recorded only that it was cut.
        readonly cutBy?: RequestCut;

        // The earliest time the provider takes another request, when it said one.
        readonly retryAtMs?: number;
      }
    | {
        readonly kind: 'turn-ended';
        readonly turnID: string;
        readonly outcome: TurnOutcome;
        readonly reason?: string;
        readonly silent: boolean;

        // The turn leaves the model's transcript: it only woke, and ended silently with no word.
        readonly omitted: boolean;
      }
    | {
        readonly kind: 'compacted';
        readonly turnID: string | null;
        readonly requestID: string | null;

        // When null, each transcript shows the summary in the zone it opened in.
        readonly zone: string | null;

        // Why nixie asked for the summary, when known.
        readonly cause?: CompactionCause;

        // The tokens of the transcript that the summary took the place of.
        readonly tokensBefore?: number;
      }
    | { readonly kind: 'interrupt'; readonly turnID: string; readonly post?: SubjectRef }

    // The thread's verdict on a request's end said its limit is reached.
    | { readonly kind: 'limited'; readonly turnID: string; readonly requestID: string }

    // Asks for the transcript to be rebuilt or started afresh, or for the model to be chosen again.
    | { readonly kind: 'cleared'; readonly reason: ClearReason }

    // What the model was told of what happened outside the thread, with the version and the persona
    // that later news is held against. It commits just before the turn's messages.
    | ({
        readonly kind: 'news';
        readonly turnID: string;
        readonly version: string;

        // Null for a thread that names no persona, and on a record from before the persona had a
        // fingerprint of its own.
        readonly personaFingerprint: string | null;

        // When the newest outage told of ended, or null before any was.
        readonly outageToMs: number | null;

        // The newest copy that the model was told nixie was restored from, or null before any was.
        readonly restoredCopyID: string | null;
      } & ShownTime)

    // Where the turn's own actions stood once a restart had cut the turn.
    | ({ readonly kind: 'task-state'; readonly turnID: string } & ShownTime)

    // Opens a transcript with the thread's recent messages, read after afterMessageID.
    | ({
        readonly kind: 'renewed';
        readonly sourceRefs?: readonly SubjectRef[];
        readonly fileIDs?: readonly string[];
        readonly reason: RenewalReason;
        readonly afterMessageID: string | null;
      } & ShownTime)
  );

// A record of a kind that keeps its zone.
export type ZonedRecord = Extract<LoopRecord, ShownTime>;
