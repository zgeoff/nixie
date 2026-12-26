// What nixie holds that a task can be given, by name.
export interface Givable {
  readonly models: ReadonlySet<string>;
  readonly skills: ReadonlySet<string>;

  // The accounts that are on.
  readonly accountIDs: ReadonlySet<string>;
}

export interface TaskAccounts {
  // The accounts that the task is given, or null for a task that v1 held to none, which gets each one
  // that is on.
  readonly accounts: readonly string[] | null;

  // What v1 held the task to and v2 can't, each as a phrase. A task with any arrives paused.
  readonly lostHolds: readonly string[];
}

export interface GivenSettings extends TaskAccounts {
  readonly model: string | null;
  readonly skills: readonly string[];

  // What nixie has no match for, each as a phrase for the report.
  readonly dropped: readonly string[];
}
