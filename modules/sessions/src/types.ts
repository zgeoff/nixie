import type { Clock } from '@heynixie/clock';
import type { CompactionSettings } from '@heynixie/compaction';
import type {
  ContentSource,
  LogRecord,
  RecordInput,
  WriteTransaction,
} from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import type { Harness, PlanLoginsHolder, ResolvedProfile } from '@heynixie/models';
import type { RuleSource } from '@heynixie/policy/rules';
import type { DeferredToolGroup, PromptOverrides } from '@heynixie/prompts';
import type { GuestCommand, Sandbox } from '@heynixie/sandbox';
import type { StepInput, TaskMessaging, TaskReport, TasksContext } from '@heynixie/tasks/task';
import type { RunEndpoint, ToolRunModel } from '@heynixie/tools/definition';
import type { ApprovedCallRequest, ApprovedReply, ApprovedRun } from '@heynixie/tools/run';
import type { ModelCallUsage } from '@heynixie/wire/gateway';
import type { InboxMessage, SessionPoint, TurnProfile } from '@heynixie/wire/guest';
import type { StartLoopGuest } from './loop/types';
import type { StatusRegistry } from './session/build-status-registry';
import type { SessionGuard } from './utils/make-session-guard';
import type { StepCapturePort } from './utils/open-step-capture';
import type { SessionMarks } from './utils/read-session-marks';

// What a run reads to build the catalog of its own skill list.
export interface SkillCatalogInput {
  readonly thread: string;
  readonly list: readonly string[];

  // null when the harness reports none
  readonly contextWindow: number | null;
}

// What a run's definition asks to put on the pin of its task.
export interface SkillJoinInput {
  readonly thread: string;
  readonly list: readonly string[];
}

// What a step asks of the stop on model spending before it runs a turn. The server fills it when
// the deployment keeps such a stop.
export interface TurnStop {
  readonly clock: Clock;

  // the last answer of the gateway's plan logins, which a step on a plan profile reads
  readonly planLogins: PlanLoginsHolder;

  // trips the stop at a turn limit
  readonly checkTurns: () => Promise<void>;

  // holds the task while the stop of the profile's route stands, and answers whether it did
  readonly holdOnRoute: (taskID: string, profileID: string) => Promise<boolean>;

  // after a failed step: holds the task on a route at its limit, and answers whether the gateway
  // refused the step
  readonly holdOnRefusal: (step: RefusedStep) => Promise<boolean>;
}

export interface RefusedStep {
  readonly taskID: string;
  readonly route: string;
  readonly sandboxName: string;
  readonly startedAtMs: number;
}

export interface MemoryRef {
  readonly itemID: string;
  readonly version: number;
}

export type MemoryOrigin = 'owner' | 'conversation' | 'task' | 'lapse';

export interface MemoryItem extends MemoryRef {
  readonly shortID: string;

  // the text version plus the approved label edits, which a line shows as its version
  readonly revision: number;

  readonly subject: 'owner' | 'self' | 'shared';
  readonly text: string;
  readonly origin: MemoryOrigin;
  readonly source: ContentSource;

  readonly model: string | null;

  readonly recordedAt: number;

  readonly evidenceQuote: string | null;

  // the events the version cites, which a version written before sources holds none of
  readonly sources?: readonly MemorySourceRef[];

  readonly approval: MemoryApproval | null;

  // true for a version a purge wrote, which no one noted or said
  readonly isBridge?: boolean;

  // how many notes of the notebook dispute or supersede the item, set above 0 on a retrieved item
  readonly disputedBy?: number;
  readonly supersededBy?: number;
}

// An event that a memory version cites, which code read from the event's record.
export interface MemorySourceRef {
  readonly eventID: number;
  readonly kind: 'owner_message' | 'assistant_message' | 'tool_result' | 'task_message';

  // the tool whose result it is
  readonly tool: string | null;

  // the task whose thread holds the event
  readonly task: string | null;

  // a forget of the event began, so the event is gone and the version keeps the source
  readonly isForgotten: boolean;
}

export interface MemoryApproval {
  readonly isQuotePasted: boolean;
}

export interface MemoryLineOptions extends MessageTimeOptions {
  readonly ownerName: string;
}

export interface PinnedCoreUse {
  readonly items: number;
  readonly tokens: number;
  readonly budget: number;
}

export interface SessionIndex {
  // the block's text; '' when the block is omitted
  readonly text: string;

  // the active items that are not pinned
  readonly items: number;

  // the block's counted tokens
  readonly tokens: number;

  // the index's token budget
  readonly budget: number;
}

export interface TurnMemoryAsk {
  readonly text: string;
  readonly thread: string;
  readonly excludedWords: readonly string[];

  // what the session holds, which no push picks again
  readonly held: SessionHeld;
}

export interface SessionHeld {
  // each read is lazy: the memory module calls it only when it needs the answer
  readonly readVersions: () => Promise<readonly MemoryRef[]>;

  // The sequence after which the thread's memory writes belong to the session, or null when the
  // session holds none. No push picks an item that the session wrote.
  readonly readWriteStart: () => Promise<number | null>;
}

export type TurnMemory =
  | {
      readonly kind: 'placed';
      readonly items: readonly MemoryItem[];
      readonly selfNotes: readonly MemoryItem[];
    }
  | { readonly kind: 'none' };

export interface ConversationMemory {
  readonly readIndex: () => Promise<SessionIndex>;
  readonly readPinnedCore: () => Promise<readonly MemoryItem[]>;
  readonly readPinnedCoreUse: () => Promise<PinnedCoreUse>;
  readonly readTurnMemory: (ask: TurnMemoryAsk) => Promise<TurnMemory>;
  readonly readShortIDs: (itemIDs: readonly string[]) => Promise<ReadonlyMap<string, string>>;
}

export interface ConversationMemorySettings {
  readonly rebuildTokens: number;

  readonly ownerName: string;

  readonly agentNames: readonly string[];
}

export interface MessageTimeOptions {
  readonly defaultZone: string;
  readonly now: Date;
}

// What the element that starts a turn tells the model: each gap shows in short units, and is null
// when there is nothing to measure from.
export interface TurnGaps {
  readonly sinceYourLastTurn: string | null;
  readonly sinceOwnerLastWrote: string | null;
}

// Reads the gaps for the record that starts a turn, or that cuts into one, at the time of the call.
export type GapReader = (record: LogRecord) => Promise<TurnGaps>;

export interface ImageTally {
  readonly bytes: number;
  readonly count: number;
}

export type SessionCleanupCause =
  | { readonly itemID: string }
  | { readonly recordSequence: number }

  // a reset of the conversation, from the sequence of the thread's last record
  | { readonly resetSequence: number }
  | { readonly momentID: string }
  | { readonly noteID: string }
  | { readonly connectionID: string }
  | { readonly textID: string };

export interface SessionDefinitions {
  readonly persona: string;
  readonly prompts: PromptOverrides;
  readonly personaHash: string;
  readonly policyHash: string;
}

export type SessionFrame =
  | { readonly kind: 'conversation' }

  // A voice call's thread. It runs the conversation's turn code under the voice-call prompt, and
  // its session opens with the conversation through `seedThrough` and then the call's own thread.
  | {
      readonly kind: 'call';
      readonly callID: string;
      readonly seedThrough: number;
      readonly prompt: string;
    }
  | { readonly kind: 'task'; readonly startedBy: string; readonly report: TaskReport };

export interface InStepSettled {
  // the sequence of the outcome record that the action wrote
  readonly outcomeSequence: number;

  // what the call returned, or null for a call that did not run
  readonly reply: ApprovedReply | null;
}

export interface InStepActions {
  // whether the task holds an approved call that its next step has to run
  readonly probePending: (taskID: string) => Promise<boolean>;

  // runs each such call under the step's lease, through the step's own tool run
  readonly run: (request: InStepRunRequest) => Promise<readonly InStepSettled[]>;

  // What each call that ran returned, by the sequence of its outcome record, which a later turn
  // reads when its batch ends before the outcome. A restart empties it, and a forget's session
  // cleanup drops the replies of each task it cleans. A turn then reads what the result record kept.
  readonly replies: Map<number, ApprovedReply>;
}

export interface InStepRunRequest {
  readonly lease: StepInput['lease'];
  readonly runCall: (request: ApprovedCallRequest) => Promise<ApprovedRun>;

  // the loop step's own check, in each transaction that starts an attempt, after the lease check
  readonly requireUncut?: (tx: WriteTransaction) => Promise<void>;
}

// What a role's runner needs to run the loop step, on a profile whose harness record has roles.
export interface LoopSettings {
  // starts the guest of one request: startLoopGuest, or a scripted guest in a test build
  readonly startGuest: StartLoopGuest;

  // how many unanswered requests in a row stop the conversation's turn
  readonly unansweredLimit: number;

  // the age past which the expiry sweep takes a result, and a transcript opens again
  readonly expireAfterMs: number;

  // the most bytes of one frame to the guest: the guest's decoder limit unless a test gives less
  readonly frameLimitBytes?: number;
}

export interface LoopHarness extends LoopSettings {
  // the most images, and the most base64 bytes of images, that one request carries: the profile's
  readonly images: ImageTally;

  // Marks the sandbox of a guest whose stop the step abandoned at once, so no step starts a guest
  // in it or keeps it again, and removes it in the background with no wait.
  readonly removeSandbox: (sandbox: Sandbox) => void;

  // true for a sandbox that removeSandbox marked, which may still list until its removal ends
  readonly isSandboxAbandoned: (sandboxID: string) => boolean;
}

export interface ConversationRun {
  readonly context: TasksContext;
  readonly frame: SessionFrame;

  // the log the session reads starts after this sequence, which gives a fresh session to each task
  // run of a definition's task
  readonly sinceSequence?: number;
  readonly profile: ResolvedProfile;

  readonly harness: Harness;

  // The groups of tools that the run's model loads with a search, which the conversation's prompt
  // lists; read at each turn. Absent, the prompt lists none.
  readonly readToolGroups?: () => Promise<readonly DeferredToolGroup[]>;

  // the harness's turn profile for a kept session, with the capture's base URL once a step opens one
  readonly turnProfile: TurnProfile;
  readonly sandbox: Sandbox;

  readonly endpoint: Pick<
    RunEndpoint,
    'startStep' | 'runApproved' | 'readTools' | 'runCall' | 'settleCall'
  >;

  // Set exactly when the harness record has roles: the step runs on the transcript records.
  readonly loop?: LoopHarness;

  // The approved calls of the tools that run inside the turn, which the step runs before its turn.
  // Absent, no step runs one.
  readonly inStepActions?: InStepActions;

  // set with spendStop: the step checks the turn count and the stop before its turn
  readonly spend?: TurnStop;
  readonly model: ToolRunModel;
  readonly command: GuestCommand;

  // the most model API calls one turn makes; a turn with no limit runs until the model ends it
  readonly modelCallLimit?: number;
  readonly onModelCall?: (usage: ModelCallUsage) => Promise<void>;

  // the turn-input log: each step of the run opens a capture and closes it at its end
  readonly turnInputs?: StepCapturePort;

  readonly getDefinitions: () => SessionDefinitions;

  readonly loadOrPinSkillCatalog?: (taskID: string) => Promise<string | null>;

  readonly readTurnNote?: (request?: TurnNoteRequest) => Promise<TurnNote>;

  readonly status: StatusRegistry;

  readonly memory?: () => ConversationMemory;
  readonly memorySettings: ConversationMemorySettings;
  readonly compaction: CompactionSettings;

  readonly defaultZone: string;

  // the status of the connections a task run is pinned to, as text; see the sandbox runner's option
  readonly readConnectionStatus?: (
    pinned: ReadonlySet<string>,
    timeZone: string,
  ) => Promise<string>;

  readonly messaging: TaskMessaging;

  readonly imageBudget: ImageTally;

  readonly session: SessionGuard;

  // empties the web fetch pause of every host; a forget runs it so a host name outlives no session
  readonly clearFetchPauses: () => void;

  readonly log: Logger;
}

export type SessionState =
  | 'fresh'
  | 'summarized'
  | 'resumable'
  | 'compaction-due'
  | 'invalidated'
  | 'lost'
  | 'unkept';

type LiveSessionState = Extract<SessionState, 'resumable' | 'compaction-due'>;

export type SessionEvent = 'open' | 'resume' | 'compact';

export interface LiveSessionPosition {
  readonly state: LiveSessionState;
  readonly boundary: SessionPoint;
}

type InvalidationCause = 'forget' | 'persona';

export type SessionPosition =
  | LiveSessionPosition
  | {
      readonly state: 'invalidated';
      readonly boundary: SessionPoint | null;
      readonly cause: InvalidationCause;
    }
  | {
      readonly state: Exclude<SessionState, LiveSessionState | 'invalidated'>;
      readonly boundary: SessionPoint | null;
    };

export interface SessionStep {
  readonly run: ConversationRun;
  readonly input: StepInput;
  readonly definitions: SessionDefinitions;

  readonly skillCatalog: string | null;
  readonly signal: AbortSignal;
  readonly marks: SessionMarks;
  readonly position: SessionPosition;

  // the wait notices in the inbox that an earlier turn's opening told
  readonly toldWaitNotices: ReadonlySet<number>;
}

export interface InboxPlan {
  readonly canCompact: boolean;
  readonly before: readonly RecordInput[];
}

export interface TurnNote {
  readonly text: string | null;
  readonly throughSequence: number;

  readonly eventCount: number;

  // where the content of the events that the note lists came from
  readonly sources: readonly RuleSource[];
}

export type SessionStart =
  | { readonly kind: 'first' }
  | { readonly kind: 'compaction' }
  | {
      readonly kind: 'rebuild';

      // null: a step from unkept
      readonly reason: 'lost' | InvalidationCause | 'images' | null;
      readonly lostSessionID: string | null;
    };

export interface TurnNoteRange {
  readonly after: number;
  readonly through: number;
}

export interface TurnNoteRequest {
  readonly span?: TurnNoteRange;
  readonly isNewSession?: boolean;
}

export interface NotedEvent<Detail> {
  readonly sequence: number;

  readonly at: number;
  readonly detail: Detail;
}

export interface EventSettings {
  readonly ownerName: string;

  readonly timeZone: string;
}

export interface EventKind<Detail> {
  readonly name: string;
  readonly read: (range: TurnNoteRange) => Promise<readonly NotedEvent<Detail>[]>;

  readonly complete?: (
    events: readonly NotedEvent<Detail>[],
  ) => Promise<readonly NotedEvent<Detail>[]>;
  readonly render: (detail: Detail, settings: EventSettings) => string;

  readonly isUncapped?: boolean;

  readonly isSessionBound?: boolean;

  // where the text of the kind's events came from, when it is content from outside the owner's own
  // messages; a turn that lists one of these events counts the source as read
  readonly source?: RuleSource;
}

export interface ReadEvent {
  readonly kind: string;
  readonly sequence: number;
  readonly at: number;
}

export interface BoundEvent {
  readonly sequence: number;
  readonly at: number;
  readonly render: (settings: EventSettings) => string;
}

export type EventRegistry = readonly {
  readonly name: string;
  readonly read: (range: TurnNoteRange) => Promise<readonly ReadEvent[]>;
  readonly complete: (events: readonly ReadEvent[]) => Promise<readonly BoundEvent[]>;
  readonly isUncapped: boolean;
  readonly isSessionBound: boolean;
  readonly source: RuleSource | null;
}[];

// A message for the running turn. cutsCall is true when it cuts the model call in flight.
export interface LiveInboxMessage {
  readonly message: InboxMessage;
  readonly cutsCall: boolean;
}
