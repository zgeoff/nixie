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
  readonly actors: Pick<KernelPorts, 'createActor' | 'retireActor'>;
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

  readonly canGrant: (actor: Pick<Actor, 'id'>) => boolean;
  readonly canInspect: (actor: Pick<Actor, 'id'>) => boolean;
  readonly reservedNames?: readonly string[];

  // The outer limit of what an agent may be granted: the tools the distribution allows an
  // assistant now. An agent holds no operation that isn't listed here.
  readonly listPermitted: () => readonly PermittedTool[];

  // What the work of every agent may use beside its tools, such as the reads a turn begins with.
  readonly keptOperations: readonly string[];

  // What keptOperations let an agent do, as whole sentences that the card for a new agent shows,
  // because it does that with no tool. Left out, the card says nothing of it.
  readonly keptAccess?: string;

  readonly readCloneTexts?: WiredReadPort<
    [agent: Extract<AgentRead, { kind: 'active' }>],
    Pick<AgentProfile, 'persona' | 'instructions'>
  >;

  // Ask someone with grant authority when policy alone would allow an unprivileged
  // caller to create an agent or widen access. Without this, refuse that request.
  readonly creationApproval?: { readonly questionLimitMs: number };

  readonly readWaitingQuestions?: KernelPorts['readWaitingQuestions'];

  readonly readRetirementWork?: WiredReadPort<[agentID: string], readonly RetirementItem[]>;

  // Runs with the retirement so other features can cancel the agent's scheduled work atomically, and
  // returns the triggers it stopped.
  readonly onRetire?: WiredPort<[agentID: string], readonly StoppedTrigger[]>;
}

interface StoppedTrigger {
  readonly triggerID: string;
  readonly threadID: string;
  readonly note: string | null;
}

interface RetirementItem {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}

export interface AgentIdentity {
  readonly agentID: string;
  readonly actor: Actor;

  readonly grant: SubjectRef;
}

export interface AgentProfile {
  readonly name: string;
  readonly persona: string | null;
  readonly instructions: string | null;

  // The preferred model, or null for the distribution's default.
  readonly model: string | null;
  readonly hasMemory: boolean;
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
      readonly reason: 'unreadable';
      readonly identity: AgentIdentity;
    }
  | { readonly kind: 'missing' };

// One registered agent. name is a fixed label once the words that hold it are erased.
export interface DirectoryAgent {
  readonly registeredSeq: number;
  readonly actorSource: 'kernel' | 'registry' | 'installation';
  readonly agentID: string;
  readonly actorID: string;
  readonly name: string;
  readonly state: 'active' | 'retired';
}

export interface AgentDirectory {
  readonly findGrant: (
    actorID: string,
  ) => { readonly label: string; readonly subject: SubjectRef } | null;
  readonly listAgents: () => readonly DirectoryAgent[];
}

export interface HeldDirectory extends AgentDirectory {
  readonly projection: MemoryProjection;
}
