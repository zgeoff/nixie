import type { Heard, Next, Script } from '@heynixie/script-replay';

export interface ReplayWork {
  readonly script: Script;
  readonly heard: readonly Heard[];
}

export interface ReplayJob extends ReplayWork {
  readonly jobID: string;
}

export interface DoneJob {
  readonly jobID: string;
  readonly next: Next;
}

// The program asks for work, and gives back what came of its last.
export interface WorkRequest {
  // Which start of the program asks.
  readonly opening: string;
  readonly done: DoneJob | null;
}
