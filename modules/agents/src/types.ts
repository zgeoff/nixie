import type {
  Actor,
  KernelPorts,
  MemoryProjection,
  SubjectRef,
  WiredPort,
  WiredReadPort,
} from '@heynixie/kernel';

export interface PermittedTool {
  readonly operation: string;
  readonly toolName: string;

  // The operations that come with the tool, which no model names.
  readonly covers?: readonly string[];
}

export interface AgentAccount extends SubjectRef {
  readonly name: string;
}

export interface AgentsOptions {
  readonly accounts: {
    readonly types: readonly string[];
    readonly list: WiredReadPort<[], readonly AgentAccount[]>;
  };

  readonly pickSkills: WiredReadPort<
    [names: readonly string[]],
    | { readonly kind: 'found' }
    | {
        readonly kind: 'unknown';
        readonly unknown: readonly string[];
        readonly skills: readonly string[];
      }
  >;

  readonly parsePlaces: (
    places: readonly string[],
  ) =>
    | { readonly kind: 'parsed'; readonly places: readonly string[] }
    | { readonly kind: 'invalid'; readonly sentence: string };
  readonly collectWiderPlaces: (
    asked: readonly string[],
    held: readonly string[],
  ) => readonly string[];

  // Whether the actor is the user who can choose the default agent.
  readonly isOwner: (actor: Pick<Actor, 'id'>) => boolean;

  // What the user reads as their own name in a refusal.
  readonly ownerName: string;

  // The installed assistant, which the original agent keeps.
  readonly originalActor: Actor;

  // Every installed actor, whose ID and label no other agent takes.
  readonly installedActors: readonly Actor[];

  // The outer limit of what an agent may be granted: the tools the distribution allows an
  // assistant now. An agent holds no operation that isn't listed here.
  readonly listPermitted: () => readonly PermittedTool[];

  // What the work of every agent may use beside its tools, such as the reads a turn begins with.
  readonly keptOperations: readonly string[];

  // What reaches the shared memory, which an agent with shared memory off can't use.
  readonly memoryOperations: readonly string[];

  // What keptOperations let an agent do, as whole sentences that the card for a new agent shows,
  // because it does that with no tool. Left out, the card says nothing of it.
  readonly keptAccess?: string;

  // The words of each of the user's rules that holds the actor back by naming it, and so holds an
  // added agent back too. The card for a new agent shows them. Left out, it shows none.
  readonly readInheritedRules?: WiredReadPort<
    [actor: Pick<Actor, 'id' | 'label'>],
    readonly string[]
  >;

  readonly readCloneTexts?: WiredReadPort<
    [agent: Extract<AgentRead, { kind: 'active' }>],
    Pick<AgentProfile, 'persona' | 'instructions'>
  >;

  // Makes a request for a new agent by anyone but the user wait for their yes, though the policy
  // allows it. questionLimitMs is how long that question waits when a rule would have let the
  // request run. Left out, the distribution's policy alone decides.
  readonly creationApproval?: { readonly questionLimitMs: number };

  readonly readWaitingQuestions?: KernelPorts['readWaitingQuestions'];

  readonly readRetirementWork?: WiredReadPort<[agentID: string], readonly RetirementItem[]>;

  // Runs with the retirement so other features can cancel the agent's scheduled work atomically.
  readonly onRetire?: WiredPort<[agentID: string], void>;
}

interface RetirementItem {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}

export interface AgentIdentity {
  readonly agentID: string;
  readonly actor: Actor;
  readonly isOriginal: boolean;

  // The subject whose stop ends the actor's capabilities, which the host adds to the cause of each.
  // null when a registration has no grant lifetime.
  readonly lifetime: SubjectRef | null;
}

export interface AgentProfile {
  readonly name: string;
  readonly persona: string | null;
  readonly instructions: string | null;

  // The preferred model, or null for the distribution's default.
  readonly model: string | null;
  readonly sharedMemory: boolean;
  readonly accounts: readonly SubjectRef[] | null;
  readonly skills: readonly string[] | null;
  readonly places: readonly string[] | null;
  readonly version: number;
}

// The outer limit on what work of the agent may do. distribution: the registry adds no limit, so
// the distribution's own limits and the user's rules decide, as for the installed assistant.
// listed: only these operations, and none when empty. Neither grants anything by itself.
export type AgentAccess =
  | { readonly kind: 'distribution' }
  | { readonly kind: 'listed'; readonly operations: readonly string[] };

export type AgentRead =
  | {
      readonly kind: 'active';
      readonly identity: AgentIdentity;
      readonly profile: AgentProfile;
      readonly access: AgentAccess;
    }
  | { readonly kind: 'retired'; readonly identity: AgentIdentity }

  // Its words are erased for good. The identity stays, so history can still tell its actions apart.
  | { readonly kind: 'forgotten'; readonly identity: AgentIdentity }
  | {
      readonly kind: 'held';
      readonly reason: 'unreadable' | 'mismatched-original';
      readonly identity: AgentIdentity;
    }
  | { readonly kind: 'missing' };

export type OriginalRegistration =
  | { readonly kind: 'registered' | 'kept'; readonly agentID: string }

  // The stored original agent belongs to another actor than the installed assistant.
  | { readonly kind: 'mismatched'; readonly agentID: string };

export interface RegisteredActor {
  readonly state: 'active' | 'retired';
  readonly actor: Actor;
  readonly lifetime: SubjectRef;
}

export type AgentDirectoryEntry =
  | { readonly state: 'active'; readonly actor: Actor; readonly lifetime: SubjectRef }
  | { readonly state: 'retired'; readonly actor: Actor }
  | { readonly state: 'missing' };

// One registered agent. name is a fixed label once the words that hold it are erased.
export interface DirectoryAgent {
  readonly agentID: string;
  readonly actorID: string;
  readonly name: string;
  readonly state: 'active' | 'retired';
}

// The agents that the feature registered and their actors, filled from committed events and rebuilt by
// replay at start, including the profile of the installed assistant.
export interface AgentDirectory {
  readonly findActor: (actorID: string) => AgentDirectoryEntry;
  readonly listActors: () => readonly RegisteredActor[];
  readonly listAgents: () => readonly DirectoryAgent[];
}

export interface HeldDirectory extends AgentDirectory {
  readonly projection: MemoryProjection;
}
