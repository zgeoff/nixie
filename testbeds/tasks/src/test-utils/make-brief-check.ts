import type { ModelRequest } from '@heynixie/model-loop';

// Picks out the requests of the task with this brief, so a script answers each thread its own way.
export function makeBriefCheck(brief: string): (request: ModelRequest) => boolean {
  return (request) =>
    request.messages.some((message) => message.role === 'user' && message.text === brief);
}
