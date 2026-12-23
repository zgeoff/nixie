import type { Feature, JsonValue } from '@heynixie/kernel';

// What one feature adds to the story that every saved store holds.
export interface StoryPart {
  readonly feature: string;

  // Runs each operation and worker of the feature that appends an event.
  readonly write: (nixie: StoryNixie) => Promise<void>;
  readonly reads: readonly StoryRead[];

  // Paths in the feature's own events whose keys are data, such as 'payload.byFile'.
  readonly dataKeys?: readonly string[];
}

export interface StoryNixie {
  // Acts as the user, and throws unless the action is done.
  readonly act: (operation: string, input: JsonValue) => Promise<JsonValue>;

  // Does one round of a worker's work, such as timers.due-timers.
  readonly runWorker: (name: string) => Promise<void>;
  readonly advance: (durationMs: number) => void;

  // Adds a read to the part's own, for an input that holds an ID the story made.
  readonly addRead: (operation: string, input: JsonValue) => void;
}

export interface StoryRead {
  readonly operation: string;
  readonly input: JsonValue;
}

export interface SavedRead extends StoryRead {
  readonly output: JsonValue;
}

export interface SavedReads {
  // When the story ended, where the check stops the clock.
  readonly atMs: number;
  readonly reads: readonly SavedRead[];
}

// Kinds that the story doesn't write, each with its reason.
export type UnwrittenKinds = Readonly<Record<string, string>>;

// Swaps features of the plan, for a test of what a changed feature does to a saved store.
export type ChangeFeatures = (features: readonly Feature[]) => readonly Feature[];
