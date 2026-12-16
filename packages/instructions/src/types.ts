export interface PromptOwner {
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
    };
  };
}

export type PromptID = keyof PromptContexts;

export interface PromptPart<Context> {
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

// A file of the definitions folder that nixie can't apply, and why.
export interface DefinitionsProblem {
  readonly path: string;
  readonly reason: string;
}

export interface Definitions {
  // The owner's persona, or '' for none.
  readonly persona: string;
  readonly prompts: PromptOverrides;

  // What the folder holds that this release reads past, each said once, for the start log.
  readonly warnings: readonly DefinitionsProblem[];
}

export type ParsedDefinitions =
  | { readonly kind: 'parsed'; readonly definitions: Definitions }
  | { readonly kind: 'refused'; readonly problems: readonly DefinitionsProblem[] };

// Reads one file of the definitions folder by its path inside the folder, or undefined when there
// is none.
export type ReadDefinitionFile = (path: string) => Promise<string | undefined>;
