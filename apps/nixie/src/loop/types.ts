import type { AgentOptions, AgentSurface, ContextSource, PricedRequest } from '@heynixie/agent';
import type { AgentsOptions } from '@heynixie/agents';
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
  WiredPort,
  WiredRead,
  WiredTx,
} from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { createModels } from '@heynixie/models';
import type { createRules } from '@heynixie/rules';
import type { SandboxHost } from '@heynixie/sandboxes';
import type { SecretsService } from '@heynixie/secrets';
import type { CodeWiring } from '../code/build-code-feature.ts';
import type { ReadCallParent } from '../types.ts';
import type { NixieExecute } from './list-nixie-surfaces.ts';

type Ordinary = NonNullable<ReturnType<typeof createConversation>['ordinary']>;

export type OrdinaryPromptPorts = Pick<
  Ordinary,
  'readParticipation' | 'resolveParticipant' | 'readAgentThreads'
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

  // Every feature installed, some of which bring tools of their own.
  readonly listFeatures: () => readonly Feature[];
}

export interface NixieAssistantNeeds {
  readonly readCallParent: ReadCallParent;

  readonly files: FilesService;
  readonly secretsService: Pick<SecretsService, 'scrubText' | 'scanText'>;
  readonly ruling: Pick<
    ReturnType<typeof createRules>,
    'policy' | 'parseGrantPlaces' | 'collectWiderPlaces'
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
  readonly agentAccounts: NonNullable<AgentsOptions['accounts']>;

  // The name of the device that a session signed in on, or null for a session nixie does not know.
  readonly readDeviceName: (wired: WiredRead, sessionID: string) => Promise<string | null>;

  // The fetched pages that a code run may read.
  readonly pages: NonNullable<CodeWiring['pages']>;

  readonly capability: KernelPorts['capability'];
  readonly actorPorts: Pick<KernelPorts, 'createActor' | 'retireActor'>;
  readonly readWaitingQuestions: KernelPorts['readWaitingQuestions'];
  readonly readActionWork: KernelPorts['readActionWork'];
  readonly onRetireAgent: WiredPort<[agentID: string], void>;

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
