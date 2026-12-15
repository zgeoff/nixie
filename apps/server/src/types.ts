import type { ActionAttemptOptions } from '@heynixie/actions';
import type { APIContext, FeatureProcedures } from '@heynixie/api';
import type { SpeechLayer } from '@heynixie/calls';
import type { Clock } from '@heynixie/clock';
import type { CodingStartParts } from '@heynixie/coding';
import type { ActionConnector } from '@heynixie/connectors/connector';
import type { FeatureID, HostContractClient } from '@heynixie/contract';
import type { DefinitionsInForce, DefinitionsSource } from '@heynixie/definitions';
import type { Logger } from '@heynixie/logger';
import type { Encoder } from '@heynixie/memory';
import type { ModelCredentials } from '@heynixie/models';
import type { buildReminderTools } from '@heynixie/reminders';
import type { SandboxAdapter, SandboxImageKey } from '@heynixie/sandbox';
import type { SpendContext } from '@heynixie/spend';
import type { TasksContext } from '@heynixie/tasks/task';
import type { ToolDefinition } from '@heynixie/tools/definition';
import type { RelatedMemoryLookup } from '@heynixie/tools/related';
import type { TriggerSource } from '@heynixie/triggers/source';
import type { TurnInputs } from '@heynixie/turn-inputs';
import type { HeldSlot } from './credential/create-held-slot';
import type { DeploymentConfig } from './deployment/deployment-config-schema';
import type { Tools } from './part/tools';
import type { PhonePart } from './phone/start-phone-part';
import type { SandboxAdapterOptions } from './sandbox/create-sandbox-adapter';
import type { SandboxImages } from './sandbox/load-sandbox-manifest';
import type { SeedInputs } from './seed/build-seed-inputs';
import type { TestCredentialSite } from './server/build-test-credential-checks';
import type { CrashHarness } from './server/join-crash-harness';
import type { SpendInputs } from './spend/create-spend-inputs';
import type { StartState } from './utils/build-start-state';
import type { DecisionPointFactory } from './utils/make-server-decisions';
import type { VaultSlot } from './vault/create-vault-slot';

export interface ActionConnectors extends Pick<
  ActionAttemptOptions,
  'readHeldToolPrefixes' | 'admitTool'
> {
  readonly connectors: ReadonlyMap<string, ActionConnector>;
}

export interface Cleanup {
  readonly signal: AbortSignal;

  readonly abort: () => void;

  readonly defer: (stop: () => Promise<void> | void) => Promise<void>;

  readonly stop: () => Promise<void>;
}

export interface InForce {
  readonly read: () => DefinitionsInForce | null;
  readonly set: (inForce: DefinitionsInForce) => void;
}

export interface ReminderRuntime {
  readonly buildTools: (
    relatedMemory: RelatedMemoryLookup,
  ) => ReturnType<typeof buildReminderTools>;
  readonly makeReadOffAt: (startedAtMs: number) => (dueMs: number) => Promise<boolean>;
}

export interface FeatureTools {
  readonly group: 'computer' | 'communications' | 'definitions';
  readonly conversationOnly?: readonly ToolDefinition[];
  readonly availableToTasks: readonly ToolDefinition[];
}

export interface FeatureContribution {
  readonly buildTools?: (relatedMemory: RelatedMemoryLookup) => FeatureTools;
  readonly connectors?: ReadonlyMap<string, ActionConnector>;
  readonly sources?: readonly TriggerSource[];
  readonly procedures?: FeatureProcedures;
  readonly makeReadOffAt?: ReminderRuntime['makeReadOffAt'];
  readonly phone?: Pick<PhonePart, 'bindForget' | 'forgetter' | 'fake'>;
}

export interface LiveFeatures {
  readonly canSetReminder: boolean;
  readonly buildTools: (relatedMemory: RelatedMemoryLookup) => readonly FeatureTools[];
  readonly connectors: ReadonlyMap<string, ActionConnector>;
  readonly sources: readonly TriggerSource[];
  readonly procedures: FeatureProcedures;
  readonly makeReadOffAt: ReminderRuntime['makeReadOffAt'] | null;
  readonly phone: NonNullable<FeatureContribution['phone']> | null;
}

export interface ServerParts {
  readonly config: DeploymentConfig;
  readonly images: SandboxImages;
  readonly log: Logger;
  readonly cleanup: Cleanup;
  readonly state: StartState;
  readonly context: TasksContext;
  readonly apiContext: APIContext;
  readonly tools: Tools;
  readonly decisions: DecisionPointFactory;
  readonly source: DefinitionsSource;
  readonly buildPolicy: SeedInputs['buildPolicy'];
  readonly tasks: SeedInputs['tasks'];
  readonly inForce: InForce;
  readonly credentials: ModelCredentials;
  readonly heldSlot: HeldSlot;
  readonly vaultSlot: VaultSlot;

  // the gateway that counts every model request, or null when the config sets no spendStop
  readonly spend: SpendInputs | null;

  // the spending stop's context, or null without spendStop
  readonly spendContext: SpendContext | null;

  // whether the start checks left the gateway without its limits
  readonly isSpendUnanswered: boolean;
  readonly turnInputs: TurnInputs;

  readonly encoder: Encoder | null;

  readonly onFailure: (error: unknown) => void;
}

// A crash harness brings the clock it advances, so a test passes either a harness or a clock of its
// own, and the server never runs on 2 clocks.
export type ServerClock =
  | { readonly harness?: CrashHarness; readonly clock?: never }
  | { readonly harness?: never; readonly clock?: Clock };

export type CLIIO = ServerClock & {
  readonly log: Logger;

  readonly print: (text: string) => void;

  // writes bytes to stdout as they are, with no newline
  readonly writeBytes?: (bytes: Uint8Array) => void;

  readonly waitForSignal: () => Promise<string>;

  readonly createSandboxAdapter?: (options: SandboxAdapterOptions) => SandboxAdapter;

  readonly credentialSite?: TestCredentialSite;

  // a speech layer that takes the place of the provider's, which a test build passes
  readonly speech?: SpeechLayer;
};

export interface CLIFlags {
  readonly config: string;
  readonly manifest: string;
  readonly needed: boolean;
  readonly sops: string;
  readonly encoder: string;
  readonly live: boolean;

  readonly hash?: string;

  readonly text?: string;

  readonly reason?: string;

  readonly name?: string;

  readonly destination?: string;
  readonly placeID?: string;

  readonly files?: string;

  readonly entry?: string;

  readonly keep?: 'nixie' | 'definitions' | 'repo';

  readonly 'keep-sessions': boolean;
  readonly only?: 'memories' | 'conversations';
  readonly yes: boolean;

  readonly 'dry-run': boolean;
  readonly database?: string;

  readonly to?: string;
  readonly from?: string;

  readonly turns?: number;
  readonly dollars?: number;

  readonly for?: string;
  readonly drop?: boolean;
  readonly limit?: number;
  readonly inputID?: string;

  readonly taskID?: string;
  readonly ruleID?: string;
  readonly definitionID?: string;
  readonly mandateID?: string;
  readonly budgetID?: string;
  readonly tool?: string;
  readonly proposalID?: string;
}

export type Command = (flags: CLIFlags, io: CLIIO, args: readonly string[]) => Promise<number>;

export interface HostTransport {
  readonly resolveSocketPath: (configPath: string) => Promise<string>;

  readonly sendHostRequest: <Answer>(
    socketPath: string,
    name: string,
    call: (client: HostContractClient) => Promise<Answer>,
  ) => Promise<Answer>;
}

export interface PartReader<Values> {
  readonly get: <Name extends keyof Values>(name: Name) => Values[Name];

  readonly find: <Name extends keyof Values>(name: Name) => Values[Name] | null;

  readonly waitFor: <Name extends keyof Values>(name: Name) => Promise<Values[Name]>;
}

export interface PartDeclaration<Values, Name extends keyof Values> {
  readonly name: Name;
  readonly needs: readonly (keyof Values)[];

  // Wait for each enabled provider before reading it. A late lookup through uses may see null
  // during startup even when the provider is enabled.
  readonly needsIfEnabled?: readonly (keyof Values)[];
  readonly uses?: readonly (keyof Values)[];

  // The feature this part belongs to. The part plan leaves the part out, and its images, when the
  // feature is off. A part with no feature is core.
  readonly feature?: FeatureID;

  // The other features whose parts this part needs. The plan fails when one of them is off.
  readonly requires?: readonly FeatureID[];

  // The image keys this part picks for itself, so nixie adds them and refuses to start without
  // them. A part whose image comes from a harness record declares none: its profile's need
  // covers it.
  readonly images?: (config: DeploymentConfig) => readonly SandboxImageKey[];

  // The image keys this part uses when the sandbox manifest holds them. nixie adds each one the
  // manifest holds and starts without the rest, so the part reads a missing image as its own
  // absence.
  readonly optionalImages?: (config: DeploymentConfig) => readonly SandboxImageKey[];

  readonly start: (parts: PartReader<Values>) => Promise<Values[Name]>;
}

export type AnyPartDeclaration<Values> = {
  [Name in keyof Values]: PartDeclaration<Values, Name>;
}[keyof Values];

export interface PartGraph<Values> {
  readonly waitFor: PartReader<Values>['waitFor'];

  readonly done: Promise<void>;
}

// A type alias, because a record's payload needs the index signature that an interface lacks.
export type StartOutage = Readonly<{
  downAtMs: number;
  upAtMs: number;
  downSequence: number;
}>;

// Builds the `coding.start` tool from what the conversation holds that it shares with `task.start`.
export type BuildCodingStart = (start: CodingStartParts) => ToolDefinition;

// An ordinary word that has nothing to do with the feature it matches
interface NameException {
  // a package folder, such as modules/api, or one file
  readonly where: string;

  // the feature IDs and outside-service names that the code there holds
  readonly names: readonly string[];
  readonly reason: string;
}

// The paths that belong to one feature, keyed by its ID. A feature's own name is no leak inside them:
// they are the feature's own code that a core package hosts.
type OwnedPaths = Readonly<Partial<Record<FeatureID, readonly string[]>>>;

export interface LeakExceptions {
  readonly owned: OwnedPaths;
  readonly names: readonly NameException[];
}
