interface StoredFailure {
  readonly cause?: string | undefined;
  readonly reason?: string | undefined;
}

// A step error stored before records carried their own cause text has only a reason. A refusal by
// a model provider still reads as one, under no provider's name, because the reason does not say
// which provider refused.
export function pickFailureCause(task: StoredFailure): string | null {
  if (task.cause !== undefined) {
    return task.cause;
  }

  const isModelRefusal =
    task.reason?.startsWith('model_api.') === true ||
    task.reason?.startsWith('model_auth.') === true;

  return isModelRefusal ? 'The model provider refused the call' : null;
}
