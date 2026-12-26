export interface TaskAccounts {
  // The accounts that the task is given, or null for a task that v1 held to none, which gets each one
  // that is on.
  readonly accounts: readonly string[] | null;

  // What v1 held the task to and v2 can't, each as a phrase. A task with any arrives paused.
  readonly lostHolds: readonly string[];
}
