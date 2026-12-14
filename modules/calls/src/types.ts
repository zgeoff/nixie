import type { BudgetsContext } from '@heynixie/budgets';
import type { Clock } from '@heynixie/clock';
import type { CheckedTables } from '@heynixie/db/migration';
import type { Definitions, Log } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import type { SkillSighting } from '@heynixie/tools/definition';
import type { Transaction } from 'kysely';
import type { VoiceConfig } from './config/voice-config-schema';
import type { CallEndedBy } from './utils/call-ended-by';

export type CallState = 'ringing' | 'connecting' | 'live' | 'ended';

type CallStartedBy = 'you' | 'nixie';

// The speech layer is the outside service that hears the user, takes turns and speaks.
export interface AudioDevice {
  readonly send: (data: Uint8Array | string) => void;
  readonly close: () => void;
}

export interface AudioLink {
  readonly receive: (data: Uint8Array | string) => void;
  readonly end: () => void;
}

export interface SpeechTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: object;
}

export interface SpeechRequest {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

export interface SpeechLayer {
  readonly supportsVoice?: (voice: string) => boolean;
  readonly attach?: (sessionID: string, device: AudioDevice) => AudioLink | null;
  readonly results?: (
    sessionID: string,
    responseID: string,
    results: readonly { id: string; text: string }[],
  ) => Promise<boolean>;
  readonly inform?: (sessionID: string, text: string) => void;

  // the provider's model that speaks the call, which each `call.spoke` record names
  readonly model: string;

  // Creates the session from the device's offer and opens the sideband. The session sets
  // `store: false`, client delegation, an acknowledgement delay, and a device data channel that
  // may receive and send no event.
  readonly open: (input: OpenSpeech) => Promise<OpenedSpeech | SpeechRefused>;

  // Sends nixie's whole answer for a hand-off; the speech layer speaks it in its own words. The
  // text is never empty. A hand-off never closes on the provider's side: `final` marks the end
  // inside nixie, and the calls module always sends `true`.
  readonly answer: (
    sessionID: string,
    handOffID: string,
    text: string,
    final: boolean,
  ) => Promise<void>;

  // Sends a line for the speech layer to say now, such as the reconnect line.
  readonly say: (sessionID: string, text: string) => Promise<void>;

  // Ends the session once the speech layer has finished the line it is speaking, so a hang-up
  // never cuts off nixie's last line.
  readonly close: (sessionID: string) => Promise<void>;
  readonly events: (sessionID: string) => AsyncIterable<SpeechEvent>;
}

export interface OpenSpeech {
  readonly tools?: readonly SpeechTool[];
  readonly sdpOffer: string;

  // The voice-call prompt, then the call's recent lines. Never a memory block.
  readonly instructions: string;

  // from the voice definitions
  readonly voice: string;
}

export interface OpenedSpeech {
  readonly sdpAnswer: string;
  readonly sessionID: string;
}

export interface SpeechRefused {
  readonly error: 'VOICE_CREDENTIAL_REFUSED' | 'SPEECH_UNAVAILABLE';
}

// `heard` is the user's speech up to a hand-off's offset or 1 s of quiet, and `hand_off` the speech
// since the last hand-off. `cut` marks a reply the user talked over, and `answer_played` says how
// the speech layer spoke an answer once it went quiet.
export type SpeechEvent =
  | {
      readonly kind: 'requests';
      readonly responseID: string;
      readonly requests: readonly SpeechRequest[];
    }
  | { readonly kind: 'started' | 'played' | 'silent' }
  | {
      readonly kind: 'heard';
      readonly text: string;
      readonly startedAtMs: number;
      readonly endedAtMs: number;
    }
  | {
      readonly kind: 'spoke';
      readonly playbackUnknown?: true;
      readonly text: string;
      readonly heardChars: number;
    }
  | { readonly kind: 'hand_off'; readonly handOffID: string; readonly request: string }
  | { readonly kind: 'cut'; readonly handOffID: string; readonly heardChars: number }
  | {
      readonly kind: 'answer_played';
      readonly handOffID: string;

      // from the answer's send to its first spoken words; an answer the layer spoke none of raises
      // no event
      readonly firstAudioMs: number;

      // the provider itself reported that the answer stopped before its end, such as by refusing a
      // part of it or ending the session while it played
      readonly isCutOffByLayer: boolean;
      readonly isInterruptedByYou: boolean;
    }
  | { readonly kind: 'session_ending' }
  | { readonly kind: 'dropped' };

// How a turn ended, as far as the answer to its hand-offs is concerned: `proposed` is a turn that
// ended on a proposal that waits for the user's approval.
export type TurnOutcome = 'answered' | 'failed' | 'proposed';

export interface VoiceLines {
  readonly holding: string;
  readonly reconnect: string;
  readonly couldntFinish: string;
  readonly needsApproval: string;
  readonly budget: string;
}

// What the `voice/` files of the definitions in force say.
export interface VoiceDefinitions {
  readonly provider?: 'grok-voice' | 'gpt-live';
  readonly model?: string;
  readonly voice: string;

  // how long a hand-off waits for nixie's answer before the speech layer says the holding line
  readonly holdAfterMs: number;

  // null when `voice/voice.yaml` sets no price, or no valid one
  readonly pricePerMinuteMicros: number | null;
  readonly lines: VoiceLines;
}

export interface CreateCallTask {
  readonly native?: true;
  readonly callID: string;

  // the last conversation sequence that the call's session opens with
  readonly seedThrough: number;
}

// What the calls module keeps in memory for the calls that run in this process.
export interface CallRuntime {
  generation: number;
  readonly briefs: Map<string, number>;
  readonly audioTickets: Map<
    string,
    { sessionID: string; identityID: string; callID: string; expiresAtMs: number }
  >;
  readTools?: () => Promise<readonly SpeechTool[]>;
  readonly skillsSeen: Map<string, SkillSighting[]>;
  readonly rounds: Map<
    string,
    { sessionID: string; responseID: string; requests: readonly SpeechRequest[] }
  >;
  readonly goodbyes: Map<string, AbortController>;

  // stops each call's watch of its speech session, by call ID
  readonly watches: Map<string, AbortController>;

  // the hand-offs of each call's current speech session, by call ID and hand-off ID
  readonly handOffs: Map<string, Map<string, HandOff>>;

  // the calls whose turn asked to hang up, which end once the turn's answer is sent
  readonly hangUps: Set<string>;

  // the live calls that wait for a new offer from the carrying device, by call ID
  readonly reconnects: Map<string, ReconnectWait>;
}

export type ReconnectCause = 'session_limit' | 'dropped' | 'restart';

interface ReconnectWait {
  readonly cause: ReconnectCause;
  readonly sinceMs: number;
}

// Where a speech event comes from: the session that made it, the signal that stops its watch, and
// the session's hand-offs, which its watch keeps after it stops so a turn that played during the
// session's close is still timed.
export interface SpeechOrigin {
  readonly sessionID: string;
  readonly signal: AbortSignal;
  readonly handOffs: Map<string, HandOff>;
}

export interface HandOff {
  // the speech session that made the hand-off, which alone may take its answer
  readonly sessionID: string;

  // when the module took the hand-off, and when it sent the answer, on the module's clock
  readonly handedOffAtMs: number;
  answeredAtMs: number | null;

  // set once the module has sent nixie's answer for the hand-off
  isAnswered: boolean;

  // the record that holds the answered reply, which a cut marks
  replyRecordID: string | null;

  // cancels the holding line's timer
  readonly holding: AbortController;
}

export interface CallsContext {
  readonly log: Log;
  readonly clock: Clock;
  readonly definitions: () => Definitions;
  readonly logEvent: Logger;
  readonly budgets: BudgetsContext;

  // the `voice` config section, or null without it, which turns calls off
  readonly voice: VoiceConfig | null;

  // the adapter that reaches the speech provider, or null when the server holds none
  readonly speech: SpeechLayer | null;
  readonly readVoiceDefinitions: () => VoiceDefinitions;

  // Creates the task that holds the call's thread, in the transaction that opens the call, and
  // returns its ID.
  readonly createTask: (tx: Transaction<unknown>, input: CreateCallTask) => Promise<string>;

  // the speech session's instructions at connect
  readonly readInstructions: (callID: string) => Promise<string>;

  // Interrupts the turn that the call's task runs, so that the user talking over a reply cuts a
  // model call in flight.
  readonly interruptTurn: (taskID: string) => Promise<void>;

  // Writes the call's report to the conversation, with no summary, when the call's task can run no
  // closing turn and has sent no report, and returns whether it wrote one.
  readonly writeStrandedReport: (
    tx: Transaction<unknown>,
    call: Pick<Call, 'callID' | 'taskID'>,
  ) => Promise<boolean>;

  // Closes the task of a ring that nobody answered, in the transaction that ends the call, so the
  // task runs no turn.
  readonly closeTask: (tx: Transaction<unknown>, taskID: string) => Promise<void>;

  // the web push that a ring sends, or null when the server sends no web push
  readonly ringPush: RingPush | null;

  // whether the time falls in the user's quiet hours
  readonly probeQuietHours: (nowMs: number) => Promise<boolean>;
  readonly runtime: CallRuntime;

  // the speech sessions of the calls that run in this process, by call ID
  readonly sessions: Map<string, string>;

  // the calls whose speech session is opening in this process, so one connect at a time opens
  readonly openings: Set<string>;
}

// How a ring reaches the user's devices. The server builds it from the web push that its channels
// send, so this module names no push service.
export interface RingPush {
  // how many devices hold a push subscription, read in the ring's transaction
  readonly countDevices: (tx: Transaction<unknown>) => Promise<number>;

  // Sends the ring's notice, which links to the answer screen of the call, to every device, and
  // returns how many push services took it, or why the ring held the notice back.
  readonly send: (ring: RingSend) => Promise<RingSendResult>;
}

interface RingSend {
  readonly callID: string;

  // Read after the subscriptions and just before the sends: how long a push service keeps the
  // notice for an offline device, which is the time the ring has left, or why the ring sends
  // nothing.
  readonly readSendCheck: () => Promise<RingSendCheck>;
}

// why a ring sends no push: do not disturb is on, or the call no longer rings
export type RingHold = 'do_not_disturb' | 'not_ringing';

export type RingSendCheck =
  | { readonly kind: 'send'; readonly timeToLiveSeconds: number }
  | { readonly kind: 'hold'; readonly reason: RingHold };

export type RingSendResult =
  | { readonly kind: 'sent'; readonly reached: number }
  | { readonly kind: 'held'; readonly reason: RingHold };

export interface CallRow {
  readonly call_id: string;
  readonly task_id: string;
  readonly state: string;
  readonly started_by: string;
  readonly carrying_session: string;
  readonly started_at: number;
  readonly connected_at: number | null;
  readonly ended_at: number | null;
  readonly ended_by: string | null;
  readonly minutes: number;
  readonly updated_sequence: number;
  readonly answered_at: number | null;
  readonly rang_sequence: number | null;
}

interface DoNotDisturbRow {
  readonly id: number;
  readonly is_on: number;
  readonly updated_sequence: number;
}

export type CallsTables = CheckedTables<
  Readonly<{ calls: CallRow; call_do_not_disturb: DoNotDisturbRow }>
>;

export interface Call {
  readonly callID: string;
  readonly taskID: string;
  readonly state: CallState;
  readonly startedBy: CallStartedBy;
  readonly carryingSession: string;
  readonly startedAtMs: number;

  // when a device answered the call, which for a ring is later than its start
  readonly answeredAtMs: number | null;
  readonly connectedAtMs: number | null;
  readonly endedAtMs: number | null;
  readonly endedBy: CallEndedBy | null;
  readonly minutes: number;

  // the sequence of the `call.rang` record of a call that nixie rang, or null for any other call
  readonly rangSequence: number | null;
}
