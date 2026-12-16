import type { ModelRequest } from '@heynixie/model-loop';

// The conversation is the one thread that may start tasks, so only its requests offer tasks_start.
export function isConversationRequest(request: ModelRequest): boolean {
  return request.tools.some((tool) => tool.name === 'tasks_start');
}
