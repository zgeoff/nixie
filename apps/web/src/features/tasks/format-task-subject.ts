// A task as a question or an activity row names it, by the name the owner sees in Tasks; a task
// nixie no longer has a record of reads as forgotten.
export function formatTaskSubject(taskName: string | null): string {
  return taskName === null ? 'a task that was since forgotten' : `the task “${taskName}”`;
}
