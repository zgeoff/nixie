interface StopFacts {
  readonly taskID: string;

  // The trigger that starts it, or null for none.
  readonly startsOn: string | null;
  readonly isWorking: boolean;
}

// Why the task that asks can't stop this one, or null. stopperID is null for the user and the
// conversation, which stop any task.
export function pickStopIssue(
  stopperID: string | null,
  facts: StopFacts,
): 'own-task' | 'has-when' | 'still-working' | null {
  if (stopperID === null) {
    return null;
  }

  if (stopperID === facts.taskID) {
    return 'own-task';
  }

  if (facts.startsOn !== null) {
    return 'has-when';
  }

  return facts.isWorking ? 'still-working' : null;
}
