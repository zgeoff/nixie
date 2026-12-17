// The run a turn of a task's thread acts for: the run whose message opened the turn.
export interface TurnRun {
  readonly taskID: string;
  readonly runEventID: string;
  readonly runID: string;

  // The newest message this process's turns read from the run, or null before any read.
  readonly readMessageID: string | null;
}
