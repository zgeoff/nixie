import type { AgentService } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import type { DevicesService } from '@heynixie/devices';
import type { FilesService } from '@heynixie/files';
import type {
  Actor,
  Description,
  Feature,
  Log,
  OperationsOf,
  PassNetwork,
  WiredReadPort,
} from '@heynixie/kernel';
import type { InputOf, OutputOf, ResultOf, TestHost } from '@heynixie/kernel/test-utils';
import type { SecretsService } from '@heynixie/secrets';
import type { RecordedMessage, ThreadsService } from '@heynixie/threads';
import type { ReadZone } from '@heynixie/timers';

// What a distribution hands a feature.
export interface Given {
  // The thread that a model runs for as long as the test does, such as for a conversation.
  readonly threadID: string;
  readonly readZone: ReadZone;
  readonly owner: Actor;
  readonly assistant: Actor;
  readonly threads: Pick<ThreadsService, 'readRecord' | 'wasTyped'>;
  readonly devices: Pick<
    DevicesService,
    'isSessionOpen' | 'isSessionLive' | 'isPresent' | 'readDeviceName' | 'hasLock'
  > & {
    readonly isPasskeyLive: WiredReadPort<[passkeyID: string], boolean>;
    readonly hasPasskeyEnded: WiredReadPort<[passkeyID: string], boolean>;
  };
  readonly files: Pick<FilesService, 'listKept'>;
  readonly secrets: Pick<SecretsService, 'scanText' | 'scrubText' | 'unsealing'>;
  readonly agent: Pick<AgentService, 'openTools' | 'wordForUser'>;
}

export interface TestDistributionOptions {
  // The transport beneath the secrets service. Leave out to use the test network.
  readonly network?: PassNetwork;
  readonly log?: Log;

  // The time the clock starts at, in milliseconds or as ISO 8601.
  readonly startsAt?: number | string;

  // The user's IANA zone. UTC when left out.
  readonly zone?: string;
}

// An input as a caller sends it: a default may be left out, and an ID is plain text. The operation's
// schema still checks it, so a test can send one that it refuses.
type SentInput<Input> = Input extends string
  ? Input extends object
    ? string
    : Input
  : Input extends readonly (infer Item)[]
    ? readonly SentInput<Item>[]
    : Input extends object
      ? { readonly [Key in keyof Input]?: SentInput<Input[Key]> }
      : Input;

// An operation of the features, and none of the kernel's own.
type FeatureOperationName<Features extends readonly Feature[]> = Exclude<
  keyof OperationsOf<Features> & string,
  keyof OperationsOf<[]>
>;

export interface Caller<Features extends readonly Feature[]> {
  // Returns the value, and fails the test on any other outcome.
  readonly act: <Name extends FeatureOperationName<Features>>(
    operation: Name,
    input: SentInput<InputOf<OperationsOf<Features>[Name]>>,
  ) => Promise<OutputOf<OperationsOf<Features>[Name]>>;

  // Returns any outcome.
  readonly attempt: <Name extends FeatureOperationName<Features>>(
    operation: Name,
    input: SentInput<InputOf<OperationsOf<Features>[Name]>>,
  ) => Promise<ResultOf<OperationsOf<Features>[Name]>>;
}

type AnswerOutput = OutputOf<OperationsOf<[]>['kernel.answer']>;

interface OpenCard {
  readonly operation: string;
  readonly expiresAtMs: number | null;

  // Null when the operation failed to describe itself.
  readonly description: Description | null;
}

interface CardAnswer {
  // Such as approve or reject.
  readonly choice: string;
  readonly note?: string;
  readonly edits?: NonNullable<InputOf<OperationsOf<[]>['kernel.answer']>['edits']>;
}

export interface TestDistribution<Features extends readonly Feature[]> {
  readonly owner: Caller<Features>;
  readonly assistant: Caller<Features>;
  readonly model: {
    // Queues the model's next replies. Until the first call, no model is chosen.
    readonly reply: (...replies: readonly ScriptedReply[]) => Promise<void>;
  };

  // Moves the clock on to the time, and lets due work finish. When the due work waits off the event
  // loop, wait for its outcome with waitFor from @zgeoff/testing.
  readonly advanceTo: (at: number | string) => Promise<void>;

  // Has the rules ask the user before each call of the operation from now on.
  readonly hold: (operation: FeatureOperationName<Features>) => void;
  readonly release: (operation: FeatureOperationName<Features>) => void;
  readonly readOpenCards: () => Promise<readonly OpenCard[]>;

  // Answers a card that readOpenCards returned, as the user.
  readonly answerCard: (card: OpenCard, answer: CardAnswer) => Promise<AnswerOutput>;

  // The messages of the thread that given.threadID names, oldest first.
  readonly readMessages: () => Promise<readonly RecordedMessage[]>;
  readonly restart: () => Promise<void>;

  // Leaves what a kill leaves, then starts again. A feature may call it inside a write.
  readonly crash: () => Promise<void>;

  // The test host underneath, for the log and the store. A restart or a crash replaces it.
  readonly kernel: TestHost<OperationsOf<Features>>;
}

export type BuildFeatures<Features extends readonly Feature[]> = (given: Given) => {
  readonly features: Features;
};
