interface PromptOwner {
  readonly name: string;
}

// The features whose tools the model has, so the prompt tells it where to put things only for the
// places it can reach.
export interface WiredPlaces {
  readonly memory: boolean;
  readonly reminders: boolean;
  readonly skills: boolean;
  readonly notebook: boolean;
  readonly tasks: boolean;
}

export interface PromptContexts {
  readonly session: {
    readonly persona: string;
    readonly owner: PromptOwner;
    readonly places: WiredPlaces;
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
