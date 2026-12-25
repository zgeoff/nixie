// The noun a card calls a subject by, which is the last part of its type: a task for tasks.task.
export function toSubjectNoun(subjectType: string): string {
  return subjectType.slice(subjectType.indexOf('.') + 1).replaceAll('-', ' ');
}
