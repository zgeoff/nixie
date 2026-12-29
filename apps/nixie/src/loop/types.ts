import type { AgentOptions, AgentSurface, ContextSource, PricedRequest } from '@heynixie/agent';
import type { CodingOptions } from '@heynixie/coding';
import type { createConversation } from '@heynixie/conversation';
import type { FilesService } from '@heynixie/files';
import type {
  Actor,
  Feature,
  KernelPorts,
  Log,
  ShortIDs,
  SubjectRef,
  UntypedCapability,
  WiredRead,
  WiredTx,
} from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { createModels } from '@heynixie/models';
import type { createRules } from '@heynixie/rules';
import type { SandboxHost } from '@heynixie/sandboxes';
import type { SecretsService } from '@heynixie/secrets';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import type { CodeWiring } from '../code/build-code-feature.ts';
import type { NixieTasksOptions } from '../tasks/build-nixie-tasks.ts';
import type { NixieExecute } from './list-nixie-surfaces.ts';

type Ordinary = NonNullable<ReturnType<typeof createConversation>['ordinary']>;

export type OrdinaryPromptPorts = Pick<
  Ordinary,
  'readParticipants' | 'readParticipation' | 'resolveParticipant' | 'readAgentThreads'
>;

export type MakePreviewCapability = (
  actor: Actor,
  ceiling: readonly string[] | undefined,
  cause: readonly SubjectRef[],
) => UntypedCapability;

// What the capabilities table gives each caller, read at each use, because the table is made over the
// features.
export interface NixieReach {
  // Each caller's operations and triggers, in the order of the table's rows.
  readonly forKind: (kind: string) => readonly string[];
  readonly isKindNamed: (kind: string) => boolean;

  // A task keeps permission to use a tool even while this host lacks the service to run it.
  readonly listGrantable: () => readonly string[];

  // Every feature installed, some of which bring tools of their own.
  readonly listFeatures: () => readonly Feature[];
}

export interface NixieAssistantNeeds {
  readonly files: FilesService;
  readonly secretsService: Pick<SecretsService, 'scrubText' | 'scanText'>;
  readonly ruling: Pick<
    ReturnType<typeof createRules>,
    | 'readLimitsNaming'
    | 'policy'
    | 'collectWiderPlaces'
    | 'offerGrant'
    | 'parseGrantPlaces'
    | 'takeBackGrant'
    | 'trimGrant'
  >;
  readonly modelChoice: ReturnType<typeof createModels<ProviderProfile>>;

  // The way to the coding service that you connect.
  readonly codingService: CodingOptions['service'];

  // Hears what each model request used as it ends.
  readonly onRequestPriced: (wired: WiredTx, end: PricedRequest) => Promise<void>;

  // Hears of each transcript that a thread opens, with the one that ended.
  readonly onTranscriptOpened: NonNullable<AgentOptions<ProviderProfile>['onTranscriptOpened']>;

  // The status lines of the Google accounts.
  readonly googleStatus: ContextSource;

  // The accounts of yours that a task is held to.
  readonly taskAccounts: NonNullable<NixieTasksOptions['accounts']>;

  // The name of the device that a session signed in on, or null for a session nixie does not know.
  readonly readDeviceName: (wired: WiredRead, sessionID: string) => Promise<string | null>;

  // The fetched pages that a code run may read.
  readonly pages: NonNullable<CodeWiring['pages']>;

  // Each card that waits for the user.
  readonly readWaitingQuestions: KernelPorts['readWaitingQuestions'];
  readonly onRetireAgent: Parameters<typeof buildNixieAgents>[1]['onRetire'];

  readonly notifyDue: (wired: WiredTx, name: string) => Promise<unknown>;

  // How the host of the model's sandbox is. While it isn't ready, each turn waits for it.
  readonly readSandboxHost: () => SandboxHost;
  readonly log: Log;

  // Gets each code run that broke partway.
  readonly onCodeFailure: CodeWiring['onFailure'];

  // The surfaces that every model of nixie gets.
  readonly listSurfaces: (execute: NixieExecute) => readonly AgentSurface[];
  readonly reach: NixieReach;
}

export interface StartedHost {
  readonly readPorts: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;
  readonly writePorts: <T>(work: (wired: WiredTx) => Promise<T>) => Promise<T>;
  readonly shortIDs: Pick<ShortIDs, 'readShortID' | 'resolve'>;
}
