// The model loop's thread of one task, apart from every fixed thread such as the conversation.
export function toThreadID(taskID: string): string {
  return `tasks/${taskID}`;
}
