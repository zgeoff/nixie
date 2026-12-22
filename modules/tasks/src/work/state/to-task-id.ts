import invariant from 'tiny-invariant';

// The task that a thread of tasks works for.
export function toTaskID(threadID: string): string {
  const [, taskID] = threadID.split('/');

  invariant(taskID !== undefined, 'a thread of tasks names its task');

  return taskID;
}
