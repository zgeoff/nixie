const CONVERSATION_THREAD = 'conversation';

// v1 named the conversation's thread "conversation" and each task's thread by the task's ID; v2
// keeps the conversation's name and puts a task's thread under tasks/, as the tasks feature does.
export function pickCodeScope(v1Thread: string): string {
  return v1Thread === CONVERSATION_THREAD ? CONVERSATION_THREAD : `tasks/${v1Thread}`;
}
