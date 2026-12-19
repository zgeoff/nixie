import type { Answered, Next, Script } from '@heynixie/replay';

// What nixie and the process that holds the engine say to each other.
export interface ReplayRequest {
  readonly script: Script;
  readonly history: readonly Answered[];
}

export type ReplayReply = 'ready' | Next;
