interface PromptOwner {
  readonly name: string;
}

// A part of the session prompt that the distribution words. It shows when the model can reach one of
// its features.
export interface FeaturePart {
  readonly text: string;
  readonly features: readonly string[];
}

export interface InstructionsOptions {
  // Where the model puts things, each a part by its name, in the order the prompt lists them. Pass
  // every place at each start, whatever the model reaches, because an override of a part that is
  // missing here is refused. A place can't take the name of one of the prompt's own parts.
  readonly places?: Readonly<Record<string, FeaturePart>>;

  // The rule for messages that a feature delivers, which ends the safety part.
  readonly safetyDelivered?: FeaturePart;
}

export interface PromptContexts {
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

export type PromptID = keyof PromptContexts;

export type PromptRegistry = { readonly [ID in PromptID]: PromptEntry<PromptContexts[ID]> };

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

export type PromptValues<Paths extends readonly string[]> = Readonly<Record<Paths[number], string>>;

export interface PromptOverride {
  readonly parts: Readonly<Record<string, string>>;
  readonly template: string | null;
}

export type PromptOverrides = Readonly<Partial<Record<PromptID, PromptOverride>>>;
