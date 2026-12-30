import type { ActionOrigin, Policy, WiredReadPort, field } from '@heynixie/kernel';
import type { PromptBody } from './schema/prompt-body-schema.ts';

interface PromptOwner {
  readonly name: string;
}

// A part of the session prompt that the distribution words. It shows when the model can reach one of
// its features.
export interface FeaturePart {
  readonly text: string;
  readonly features: readonly string[];
  readonly tools?: readonly string[];
}

// A prompt that another package brings, so the user can change its words too.
export interface AddedPrompt {
  // What the prompt is for, as the assistant reads it after the prompt's name, such as: the
  // instruction that shortens a long conversation. Left out, the assistant reads the name alone.
  readonly about?: string;

  // What render must be given. persona is filled in when named.
  readonly values: readonly string[];

  // The parts in order. A part may name the values and the parts before it.
  readonly parts: Readonly<Record<string, string>>;
  readonly template: string;
}

export interface InstructionsOptions {
  // Whether an actor is the user, who needs no reason for an edit.
  readonly isOwner: (actor: PromptActor) => boolean;
  readonly threads?: ThreadPromptPorts;

  // Gets each prompt whose safety part is replaced or left out, after an edit that leaves one so.
  readonly onSafetyMissing?: (prompts: readonly PromptWithoutSafety[]) => void;

  // Gets each prompt that isn't used because the user's words name something that is gone, after an
  // edit while there is one.
  readonly onUnused?: (prompts: readonly string[]) => void;

  // Where the model puts things, each a part by its name, in the prompt's order. Pass every one at
  // each start, whatever the model reaches, because an override that names a missing one isn't used.
  // None can take the name of one of the prompt's own parts.
  readonly placements?: Readonly<Record<string, FeaturePart>>;
  readonly threadPlacements?: Readonly<Record<string, FeaturePart>>;

  // The rule for messages that a feature delivers, which ends the safety part.
  readonly safetyDelivered?: FeaturePart;

  // The prompts of other packages, by name.
  readonly prompts?: Readonly<Record<string, AddedPrompt>>;
}

interface PromptActor {
  readonly id: string;
  readonly label: string;
}

export interface PromptContexts {
  readonly shared: { readonly owner: PromptOwner };
  readonly session: {
    readonly persona: string;
    readonly owner: PromptOwner;

    // The features whose tools the model has.
    readonly features: readonly string[];
  };
  readonly task: {
    readonly persona: string;
    readonly owner: PromptOwner;
    readonly task: {
      readonly name: string;
      readonly brief: string;

      // true for a task that rests between runs and reads new messages in its next run
      readonly restsBetweenRuns: boolean;
    };
  };
}

export interface AddedContext {
  readonly persona: string;
  readonly values: Readonly<Record<string, string>>;
}

export type PromptID = keyof PromptContexts;

export type PromptRegistry = { readonly [ID in PromptID]: PromptEntry<PromptContexts[ID]> } & {
  readonly added: Readonly<Record<string, PromptEntry<AddedContext>>>;
};

interface PromptPart<Context> {
  readonly text: string;
  readonly suffix?: string;

  readonly isShown?: (context: Context) => boolean;
}

export interface PromptEntry<Context> {
  readonly paths: readonly string[];

  readonly buildValues: (context: Context) => Readonly<Record<string, string>>;

  readonly parts: Readonly<Record<string, PromptPart<Context>>>;

  readonly template: string;
}

// The built-in words of a prompt, whatever it is rendered from.
export interface PromptShape {
  readonly paths: readonly string[];
  readonly parts: Readonly<Record<string, { readonly text: string }>>;
  readonly template: string;
}

export type PromptValues<Paths extends readonly string[]> = Readonly<Record<Paths[number], string>>;

export interface PromptOverride {
  readonly parts: Readonly<Record<string, string>>;
  readonly template: string | null;
}

export type PromptOverrides = Readonly<Record<string, PromptOverride>>;

export type PromptSafety = 'built-in' | 'replaced' | 'left-out';

export interface PromptWithoutSafety {
  readonly prompt: string;
  readonly safety: Exclude<PromptSafety, 'built-in'>;
}

// One stored version of the persona or of an override.
export interface HeldPrompt {
  readonly itemID: string;
  readonly version: number;
  readonly body: PromptBody;
}

export interface PromptProfile {
  readonly agentID: string;
  readonly name: string;
  readonly version: number;
  readonly persona: string | null;
  readonly instructions: string | null;
  readonly usesLegacyPersona: boolean;
}

export interface ThreadPromptFacts {
  readonly owner: PromptOwner;
  readonly profile: PromptProfile;
  readonly thread: {
    readonly id: string;
    readonly otherAgents: readonly string[];
  } | null;
  readonly memory: 'off' | 'read' | 'write' | 'read-write';
  readonly canSend: boolean;
  readonly canEndSilently: boolean;
  readonly hasReminders: boolean;
  readonly idleWakeGuidance?: string;
  readonly features: readonly string[];
  readonly tools: readonly { readonly name: string; readonly description: string }[];
}

export interface ThreadPromptPorts {
  readonly renderPolicy: Policy;
  readonly subjects: {
    readonly agent?: Parameters<typeof field.id>[0];
    readonly thread: Parameters<typeof field.id>[0];
  };
  readonly readProfile: WiredReadPort<
    [caller: ActionOrigin | null, agentID: string | null],
    PromptProfile | null
  >;
  readonly listSelections: WiredReadPort<[caller: ActionOrigin], PromptSelections>;
  readonly readSelection: WiredReadPort<
    [
      caller: ActionOrigin,
      selection: { readonly agentID: string; readonly threadID: string | null },
    ],
    ThreadPromptFacts | null
  >;
}

export interface PromptSelections {
  readonly defaultAgentID: string | null;
  readonly agents: readonly {
    readonly agentID: string;
    readonly name: string;
    readonly threads: readonly { readonly threadID: string; readonly name: string }[];
  }[];
}

export interface PromptTarget {
  readonly prompt: string;
  readonly agentID: string | null;
  readonly profile: PromptProfile | null;
  readonly fallback: PromptBody | null;
}

export interface ThreadPromptTexts {
  readonly shared: HeldPrompt | null;
  readonly persona: HeldPrompt | null;
  readonly instructions: HeldPrompt | null;
}
