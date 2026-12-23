import type { ScriptedReply } from '@heynixie/agent/test-utils';
import type { Feature, JsonValue } from '@heynixie/kernel';

// What one feature adds to the story that every saved store holds.
export interface StoryPart {
  readonly feature: string;

  // Runs each operation and worker of the feature that appends an event.
  readonly write: (nixie: StoryNixie) => Promise<void>;
  readonly reads: readonly StoryRead[];

  // Paths in the feature's own events whose keys are data, such as 'payload.byFile'. End a path in
  // .** when the whole value is data, such as the JSON Schema of a tool.
  readonly dataKeys?: readonly string[];
}

export interface StoryNixie {
  // Acts as the user, and throws unless the action is done.
  readonly act: (operation: string, input: JsonValue) => Promise<JsonValue>;

  // Does one round of a worker's work, such as timers.due-timers.
  readonly runWorker: (name: string) => Promise<void>;

  // Reports a round of a worker that failed for the reason. Two in a row show in nixie's status until
  // runWorker does a good one.
  readonly failWorker: (name: string, reason: string) => Promise<void>;

  // Backs nixie up, stops it, restores that backup and starts nixie on it, which holds all its work.
  readonly restoreBackup: () => Promise<void>;
  readonly advance: (durationMs: number) => void;

  // Gives the model its next answers, tool uses included, in the order it asks. A worker of the
  // thread, such as threads.conversation-1, sends the requests. The story fails when a request finds
  // no answer, and when a part ends with an answer that nothing asked for.
  readonly queueAnswers: (...answers: readonly ScriptedReply[]) => void;
}

interface StoryRead {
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
